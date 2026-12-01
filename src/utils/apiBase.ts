export const DEFAULT_WORKER_API_BASE = '';

export function normalizeApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return '';
}

export function buildApiUrl(path: string, apiBaseUrl?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = normalizeApiBase(apiBaseUrl ?? DEFAULT_WORKER_API_BASE);
  return base ? `${base}${cleanPath}` : cleanPath;
}
