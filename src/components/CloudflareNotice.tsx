import { AlertTriangle, Settings } from 'lucide-react';
import type { ActiveTab } from '../types';

interface CloudflareNoticeProps {
  message: string;
  targetUrl?: string;
  onNavigate: (tab: ActiveTab) => void;
}

export function CloudflareNotice({ message, targetUrl, onNavigate }: CloudflareNoticeProps) {
  return (
    <div className="rounded-xl border border-amber-500/30 bg-[#171412] p-6 space-y-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <h3 className="text-base font-semibold text-zinc-100">
            対象サイトの Cloudflare 保護により直接取得が制限されました
          </h3>
          <p className="text-sm text-zinc-300 leading-relaxed">{message}</p>
          {targetUrl && (
            <p className="text-xs font-mono text-zinc-500 break-all">対象: {targetUrl}</p>
          )}
        </div>
      </div>

      <div className="border-t border-zinc-800/80 pt-4 space-y-3">
        <p className="text-xs text-zinc-400">
          接続設定から FlareSolverr やカスタム User-Agent を設定できます。
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Settings className="w-4 h-4" />
            FlareSolverr 接続設定
          </button>
        </div>
      </div>
    </div>
  );
}
