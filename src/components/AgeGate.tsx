import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';

interface AgeGateProps {
  onConfirm: () => void;
}

export function AgeGate({ onConfirm }: AgeGateProps) {
  const [denied, setDenied] = useState(false);

  return (
    <div className="min-h-screen bg-[#0A0D14] text-zinc-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-xl border border-zinc-800/90 bg-[#111520] p-8 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-mono tracking-wider text-rose-400">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>18+ 年齢確認</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            あなたは18歳以上ですか？
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            このサイトには成人向けコンテンツ（動画・漫画・画像）が含まれています。18歳未満の方の閲覧および利用は固くお断りしています。
          </p>
        </div>

        {denied ? (
          <div className="space-y-4 border-t border-zinc-800/80 pt-5">
            <p className="text-sm text-rose-300 leading-relaxed">
              18歳未満の方は本サイトをご利用いただけません。ブラウザのタブを閉じてください。
            </p>
            <button
              type="button"
              onClick={() => setDenied(false)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              確認画面に戻る
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={onConfirm}
              className="flex-1 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap"
            >
              はい、18歳以上です
            </button>
            <button
              type="button"
              onClick={() => setDenied(true)}
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap"
            >
              いいえ（18歳未満）
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
