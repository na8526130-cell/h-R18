#!/usr/bin/env python3
import base64
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import queue
import socket
import ssl
import sys
import threading
import urllib.parse


def is_blocked_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
        if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
            addr = addr.ipv4_mapped
        return (
            addr.is_private
            or addr.is_loopback
            or addr.is_link_local
            or addr.is_multicast
            or addr.is_reserved
            or addr.is_unspecified
        )
    except ValueError:
        return True


def validate_url(raw_url: str) -> urllib.parse.ParseResult:
    parsed = urllib.parse.urlparse(raw_url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Unsupported protocol")
    hostname = (parsed.hostname or "").lower()
    if (
        not hostname
        or hostname in ("localhost", "metadata.google.internal")
        or hostname.endswith((".local", ".internal", ".localhost"))
    ):
        raise ValueError("Blocked hostname")

    try:
        ipaddress.ip_address(hostname)
        if is_blocked_ip(hostname):
            raise ValueError("Blocked private IP")
        return parsed
    except ValueError as exc:
        if "Blocked" in str(exc):
            raise

    infos = socket.getaddrinfo(
        hostname,
        parsed.port or (443 if parsed.scheme == "https" else 80),
        type=socket.SOCK_STREAM,
    )
    if not infos:
        raise ValueError("DNS resolution failed")
    for info in infos:
        ip_str = info[4][0]
        if is_blocked_ip(ip_str):
            raise ValueError("Resolved to private IP")
    return parsed


# Thread-safe keep-alive connection pool keyed by (scheme, host, port)
_POOL_LOCK = threading.Lock()
_CONN_POOLS: dict[tuple[str, str, int], queue.LifoQueue] = {}


def _get_pool(key: tuple[str, str, int]) -> queue.LifoQueue:
    with _POOL_LOCK:
        pool = _CONN_POOLS.get(key)
        if pool is None:
            pool = queue.LifoQueue(maxsize=32)
            _CONN_POOLS[key] = pool
        return pool


def _acquire_conn(scheme: str, host: str, port: int, timeout: float) -> http.client.HTTPConnection:
    pool = _get_pool((scheme, host, port))
    try:
        conn = pool.get_nowait()
        conn.timeout = timeout
        return conn
    except queue.Empty:
        if scheme == "https":
            return http.client.HTTPSConnection(host, port, timeout=timeout)
        return http.client.HTTPConnection(host, port, timeout=timeout)


def _release_conn(scheme: str, host: str, port: int, conn: http.client.HTTPConnection) -> None:
    pool = _get_pool((scheme, host, port))
    try:
        pool.put_nowait(conn)
    except queue.Full:
        try:
            conn.close()
        except Exception:
            pass


def fetch_keepalive(
    raw_url: str,
    headers: dict[str, str],
    timeout: float = 15.0,
    max_bytes: int = 20 * 1024 * 1024,
    max_redirects: int = 4,
    method: str = "GET",
    body: str | None = None,
) -> tuple[bool, int, str, dict[str, str], bytes, str, str]:
    current_url = raw_url
    req_method = "POST" if str(method).upper() == "POST" else "GET"
    req_body = body.encode("utf-8") if (body and req_method == "POST") else None
    safe_headers = {
        str(k): str(v)
        for k, v in headers.items()
        if isinstance(k, str) and isinstance(v, str)
    }
    collected_cookies: list[str] = []

    for _ in range(max_redirects + 1):
        parsed = validate_url(current_url)
        scheme = parsed.scheme
        host = parsed.hostname or ""
        port = parsed.port or (443 if scheme == "https" else 80)
        path = parsed.path or "/"
        if parsed.query:
            path = f"{path}?{parsed.query}"

        last_err = ""
        for attempt in range(2):
            conn = _acquire_conn(scheme, host, port, timeout)
            try:
                conn.request(req_method, path, body=req_body, headers=safe_headers)
                resp = conn.getresponse()
                raw = resp.read(max_bytes + 1)
                hdr_list = resp.getheaders()
                resp_headers = {k.lower(): v for k, v in hdr_list}
                for hk, hv in hdr_list:
                    if hk.lower() == "set-cookie":
                        pair = hv.split(";", 1)[0].strip()
                        if pair and pair not in collected_cookies:
                            collected_cookies.append(pair)
                status = resp.status

                if len(raw) > max_bytes:
                    conn.close()
                    return False, 413, current_url, resp_headers, b"", "Response exceeds size limit", "; ".join(collected_cookies)

                if resp_headers.get("connection", "").lower() == "close":
                    conn.close()
                else:
                    _release_conn(scheme, host, port, conn)

                if max_redirects > 0 and status in (301, 302, 303, 307, 308):
                    loc = resp_headers.get("location", "")
                    if loc:
                        current_url = urllib.parse.urljoin(current_url, loc)
                        if status in (301, 302, 303):
                            req_method = "GET"
                            req_body = None
                        break

                ok = 200 <= status < 300
                err_msg = "" if ok else f"HTTP {status}"
                return ok, status, current_url, resp_headers, raw, err_msg, "; ".join(collected_cookies)
            except (http.client.HTTPException, OSError, ssl.SSLError) as exc:
                last_err = str(exc)
                try:
                    conn.close()
                except Exception:
                    pass
                # Retry once on stale pooled connection
                if attempt == 0:
                    continue
                return False, 502, current_url, {}, b"", last_err, "; ".join(collected_cookies)
        else:
            continue

    return False, 502, current_url, {}, b"", "Too many redirects", "; ".join(collected_cookies)


def run_daemon() -> None:
    init_line = sys.stdin.readline().strip()
    init_data = json.loads(init_line or "{}")
    expected_token = str(init_data.get("token") or "")
    if len(expected_token) < 16:
        raise RuntimeError("Missing bridge token")

    class BridgeHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            return

        def do_POST(self):
            if self.path != "/fetch":
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            auth_token = self.headers.get("X-Bridge-Token", "")
            if not hmac.compare_digest(auth_token, expected_token):
                self.send_response(403)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            try:
                content_len = int(self.headers.get("Content-Length", "0"))
                body = self.rfile.read(min(content_len, 1024 * 1024))
                payload = json.loads(body.decode("utf-8"))
                url = str(payload.get("url") or "").strip()
                headers = payload.get("headers") or {}
                timeout = min(float(payload.get("timeout") or 15), 30.0)
                max_bytes = min(int(payload.get("maxBytes") or 20 * 1024 * 1024), 25 * 1024 * 1024)
                method = str(payload.get("method") or "GET")
                req_body = payload.get("body")
                max_redirects = int(payload.get("maxRedirects") if payload.get("maxRedirects") is not None else 4)

                ok, status, final_url, resp_headers, raw, err_msg, set_cookie = fetch_keepalive(
                    url,
                    headers,
                    timeout=timeout,
                    max_bytes=max_bytes,
                    max_redirects=max(0, min(max_redirects, 8)),
                    method=method,
                    body=str(req_body) if req_body is not None else None,
                )

                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("X-Bridge-Ok", "1" if ok else "0")
                self.send_header("X-Upstream-Status", str(status))
                self.send_header("X-Upstream-Final-Url", final_url)
                self.send_header("X-Upstream-Content-Type", resp_headers.get("content-type", ""))
                if resp_headers.get("content-range"):
                    self.send_header("X-Upstream-Content-Range", resp_headers["content-range"])
                if resp_headers.get("accept-ranges"):
                    self.send_header("X-Upstream-Accept-Ranges", resp_headers["accept-ranges"])
                if resp_headers.get("cf-mitigated"):
                    self.send_header("X-Upstream-Cf-Mitigated", resp_headers["cf-mitigated"])
                if set_cookie:
                    self.send_header("X-Upstream-Set-Cookie", set_cookie[:1024])
                if err_msg:
                    self.send_header("X-Bridge-Error", err_msg[:300])
                self.end_headers()
                if raw:
                    self.wfile.write(raw)
            except Exception as exc:
                err_bytes = str(exc).encode("utf-8", "ignore")
                self.send_response(500)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(err_bytes)))
                self.end_headers()
                self.wfile.write(err_bytes)

    server = ThreadingHTTPServer(("127.0.0.1", 0), BridgeHandler)
    server.daemon_threads = True
    port = server.server_address[1]
    sys.stdout.write(json.dumps({"port": port}) + "\n")
    sys.stdout.flush()
    server.serve_forever()


def run_oneshot() -> None:
    try:
        payload = json.loads(sys.stdin.read() or "{}")
        url = str(payload.get("url") or "").strip()
        headers = payload.get("headers") or {}
        timeout = min(float(payload.get("timeout") or 15), 30.0)
        max_bytes = min(int(payload.get("maxBytes") or 16 * 1024 * 1024), 25 * 1024 * 1024)
        method = str(payload.get("method") or "GET")
        req_body = payload.get("body")
        max_redirects = int(payload.get("maxRedirects") if payload.get("maxRedirects") is not None else 4)

        ok, status, final_url, resp_headers, raw, err_msg, set_cookie = fetch_keepalive(
            url,
            headers,
            timeout=timeout,
            max_bytes=max_bytes,
            max_redirects=max(0, min(max_redirects, 8)),
            method=method,
            body=str(req_body) if req_body is not None else None,
        )
        print(
            json.dumps(
                {
                    "ok": ok,
                    "status": status,
                    "finalUrl": final_url,
                    "contentType": resp_headers.get("content-type", ""),
                    "contentRange": resp_headers.get("content-range", ""),
                    "acceptRanges": resp_headers.get("accept-ranges", ""),
                    "cfMitigated": resp_headers.get("cf-mitigated", ""),
                    "setCookie": set_cookie,
                    "bodyBase64": base64.b64encode(raw).decode("ascii"),
                    "error": err_msg,
                }
            )
        )
    except Exception as err:
        print(json.dumps({"ok": False, "status": 502, "error": str(err)}))


if __name__ == "__main__":
    if "--daemon" in sys.argv:
        run_daemon()
    else:
        run_oneshot()
