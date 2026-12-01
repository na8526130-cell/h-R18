import type { ActiveTab, SiteId } from '../types';

interface PortalSiteCard {
  id: string;
  category: 'VIDEO' | 'MANGA' | 'IMAGE' | 'NOVEL' | 'TOOL';
  name: string;
  description: string;
  siteId?: SiteId;
  tabTarget?: ActiveTab;
}

const PORTAL_CARDS: PortalSiteCard[] = [
  {
    id: 'missav',
    category: 'VIDEO',
    name: 'MissAV',
    description:
      'missav.ws のジャンル・検索からHLS/HTML5ストリームを抽出して視聴・MP4保存できます。',
    siteId: 'missav',
  },
  {
    id: 'xvideos',
    category: 'VIDEO',
    name: 'XVideos',
    description:
      'xvideos.com の新着・検索からHLS (.m3u8) および高画質MP4ストリームを抽出して視聴・保存できます。',
    siteId: 'xvideos',
  },
  {
    id: 'jable',
    category: 'VIDEO',
    name: 'Jable.tv',
    description:
      'jable.tv の最新作品・検索からHLSストリームを抽出し、高画質プレイヤーで再生・MP4保存できます。',
    siteId: 'jable',
  },
  {
    id: 'xszav',
    category: 'VIDEO',
    name: 'XSZ-AV',
    description:
      'jp.xsz-av.com の無修正・AV作品を一覧・検索からストリーム再生・MP4保存できます。',
    siteId: 'xszav',
  },
  {
    id: 'twrank',
    category: 'VIDEO',
    name: 'Twrank',
    description:
      'twrank.net のTwitter動画保存ランキング（日間・週間・月間・新着）をそのまま再生・保存できます。',
    siteId: 'twrank',
  },
  {
    id: 'nijigazo',
    category: 'IMAGE',
    name: '虹画像',
    description:
      'niji-gazo.com の動画ストリーム再生および記事内画像のBase64ギャラリー閲覧に対応しています。',
    siteId: 'nijigazo',
  },
  {
    id: 'momonga',
    category: 'MANGA',
    name: 'momon-ga',
    description:
      'momon-ga.com の漫画・同人誌（作家別・人気・検索）をサーバー経由のBase64画像で安全に閲覧できます。',
    siteId: 'momonga',
  },
  {
    id: 'hitomi',
    category: 'MANGA',
    name: 'Hitomi.la',
    description:
      'hitomi.la の日本語同人誌・商業漫画・CGを新着・人気・キーワード検索から選び、すべてBase64画像で閲覧できます。',
    siteId: 'hitomi',
  },
  {
    id: 'nukibooks',
    category: 'MANGA',
    name: 'NukiBooks',
    description:
      'nukibooks.com のエロ漫画・同人誌・アーティストCG（ランキング・人気・検索）をすべてBase64画像で閲覧できます。',
    siteId: 'nukibooks',
  },
  {
    id: 'pashalism',
    category: 'IMAGE',
    name: 'ぱしゃりずむ',
    description:
      'pashalism.com のエロ画像まとめ記事をカテゴリー・検索から選び、すべてBase64画像として安全に閲覧できます。',
    siteId: 'pashalism',
  },
  {
    id: 'eropuru',
    category: 'IMAGE',
    name: 'エロプル',
    description:
      'eropuru.com の特集・ジャンル・作品ギャラリーから全サンプル画像をBase64変換して高画質表示します。',
    siteId: 'eropuru',
  },
  {
    id: 'hken',
    category: 'NOVEL',
    name: 'エチケン',
    description:
      'h-ken.net/txt の官能小説をランキング・キーワード検索から全文読込（挿絵Base64対応）し、TXT/HTML/EPUB等で保存できます。',
    siteId: 'hken',
  },
  {
    id: 'minh',
    category: 'NOVEL',
    name: 'みんなのエッチ体験',
    description:
      'min-h.com の体験談を検索・閲覧し、記事内画像のBase64埋込付きでTXT/HTML/EPUB/Markdown保存できます。',
    siteId: 'minh',
  },
  {
    id: 'pornhub',
    category: 'VIDEO',
    name: 'Pornhub',
    description:
      'jp.pornhub.com の動画一覧・検索からHLSストリームを取得し、高画質プレイヤーで再生・保存します。',
    siteId: 'pornhub',
  },
  {
    id: 'njavtv',
    category: 'VIDEO',
    name: 'njavtv',
    description:
      'njavtv.com のジャンル一覧・作品検索・HLS抽出およびMP4バックグラウンドキューを利用できます。',
    siteId: 'njavtv',
  },
];

interface PortalViewProps {
  onSelectSite: (site: SiteId) => void;
  onSelectTab: (tab: ActiveTab) => void;
}

export function PortalView({ onSelectSite, onSelectTab }: PortalViewProps) {
  return (
    <section className="mx-auto max-w-6xl py-4 md:py-8 space-y-10">
      <div className="space-y-3 max-w-2xl">
        <p className="text-xs font-mono tracking-wider text-zinc-400">
          ADULT MEDIA PROXY &amp; STREAM PLAYER
        </p>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
          MIST
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
          利用するサイトを選択してください。動画サイトはサーバープロキシ経由でストリーミング再生・MP4保存でき、漫画・画像・小説サイトはサーバーで画像を取得し Base64 変換して安全に表示します。
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {PORTAL_CARDS.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => {
              if (card.siteId) {
                onSelectSite(card.siteId);
              } else if (card.tabTarget) {
                onSelectTab(card.tabTarget);
              }
            }}
            className="group text-left rounded-xl border border-zinc-800/80 bg-[#111520] p-6 space-y-3 transition-colors hover:border-zinc-600 hover:bg-[#151A28] focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono tracking-wider text-zinc-400">
                {card.category}
              </span>
            </div>

            <h2 className="text-xl font-bold tracking-tight text-white group-hover:text-rose-400 transition-colors">
              {card.name}
            </h2>

            <p className="text-sm text-zinc-400 leading-relaxed">
              {card.description}
            </p>
          </button>
        ))}
      </div>
    </section>
  );
}
