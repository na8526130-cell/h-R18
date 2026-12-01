import { CheckSquare, FileText, Square } from 'lucide-react';
import { useState } from 'react';

interface TermsGateProps {
  onAccept: () => void;
  onDecline: () => void;
}

export const TERMS_OF_SERVICE_ARTICLES = [
  {
    title: '第1条（適用および利用資格）',
    body: '本利用規約（以下「本規約」）は、本サービス「MIST」（以下「当サイト」）の閲覧およびすべての機能の利用に関する条件を定めるものです。当サイトは18歳以上（居住地域の成人年齢以上）の方のみを対象としており、年齢確認を完了した利用者に限りご利用いただけます。',
  },
  {
    title: '第2条（提供機能とコンテンツの性質）',
    body: '当サイトは、外部サイト上の動画ストリーム（HLS / HTML5）の抽出・再生支援、および画像・漫画コンテンツのサーバー経由取得（Base64変換表示）を提供する閲覧補助ツールです。当サイト自身が動画・画像ファイルのホスティングや一次配信を行うものではありません。',
  },
  {
    title: '第3条（禁止事項）',
    body: '利用者は、当サイトの利用にあたり、以下の行為を行ってはなりません。\n1. 18歳未満の者によるアクセス、または年齢を偽って利用する行為\n2. 法令、公序良俗、または第三者の著作権・肖像権・プライバシー権を侵害する行為\n3. 取得した動画・画像を無断で再配布、商用転売、公衆送信する行為\n4. 過度な連続アクセス、自動クローリング、サーバーやプロキシ機能へ過負荷を与える行為',
  },
  {
    title: '第4条（知的財産権）',
    body: '当サイトを通じて閲覧・取得されるすべての映像、画像、文章および関連データの著作権・著作隣接権その他一切の権利は、各コンテンツの正当な権利者または外部提供元に帰属します。個人的な私的閲覧の範囲を超えて利用することは禁止されています。',
  },
  {
    title: '第5条（免責事項）',
    body: '当サイトは、外部サイトの仕様変更、アクセス制限、リンク切れ、通信障害等により発生するコンテンツの表示不可、データの欠損、または利用者に生じた一切の損害について責任を負いません。外部サイトの閲覧・保存はすべて利用者自身の責任において行うものとします。',
  },
  {
    title: '第6条（規約の変更および利用停止）',
    body: '当サイトは、必要に応じて利用者に事前通知することなく本規約を変更し、またはサービスの全部・一部を停止・終了できるものとします。変更後の本規約は、当サイト上に表示した時点から効力を生じます。',
  },
];

export function TermsGate({ onAccept, onDecline }: TermsGateProps) {
  const [agreed, setAgreed] = useState(false);

  return (
    <div className="min-h-screen bg-[#0A0D14] text-zinc-100 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-2xl w-full rounded-xl border border-zinc-800/90 bg-[#111520] p-6 sm:p-8 space-y-6">
        <div className="space-y-2 border-b border-zinc-800/80 pb-5">
          <div className="flex items-center gap-2 text-xs font-mono tracking-wider text-rose-400">
            <FileText className="w-4 h-4 shrink-0" />
            <span>利用規約</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            利用規約への同意
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            年齢確認が完了しました。サイトをご利用になる前に、以下の利用規約（全6条）をご確認のうえ同意してください。
          </p>
        </div>

        <div className="max-h-80 overflow-y-auto rounded-lg border border-zinc-800/80 bg-[#0A0D14] p-4 sm:p-5 space-y-4 text-xs sm:text-sm text-zinc-300 leading-relaxed">
          {TERMS_OF_SERVICE_ARTICLES.map((article) => (
            <div key={article.title} className="space-y-1.5">
              <h2 className="font-semibold text-white">{article.title}</h2>
              <p className="whitespace-pre-line text-zinc-400">{article.body}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setAgreed((prev) => !prev)}
          className="w-full flex items-center gap-3 rounded-lg border border-zinc-800 bg-[#0A0D14] px-4 py-3 text-left text-sm text-zinc-200 hover:border-zinc-700 transition-colors"
        >
          {agreed ? (
            <CheckSquare className="w-4 h-4 text-rose-500 shrink-0" />
          ) : (
            <Square className="w-4 h-4 text-zinc-500 shrink-0" />
          )}
          <span>上記の利用規約の内容を確認し、すべての条項に同意します</span>
        </button>

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            disabled={!agreed}
            onClick={onAccept}
            className="flex-1 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            同意してサイトに入る
          </button>
          <button
            type="button"
            onClick={onDecline}
            className="sm:w-40 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap"
          >
            同意しない（戻る）
          </button>
        </div>
      </div>
    </div>
  );
}
