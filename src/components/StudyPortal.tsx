import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FlaskConical,
  Globe2,
  GraduationCap,
  Languages,
  Loader2,
  LogIn,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { buildApiUrl } from '../utils/apiBase';

type SubjectId = 'math' | 'english' | 'japanese' | 'science' | 'social';

interface QuizQuestion {
  id: string;
  grade: '中1' | '中2' | '中3';
  prompt: string;
  choices: string[];
  answerIndex: number;
  explanation: string;
}

interface StudyTerm {
  id: string;
  grade: '中1' | '中2' | '中3';
  term: string;
  answer: string;
  note: string;
}

interface SubjectData {
  id: SubjectId;
  name: string;
  shortName: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
  summary: string;
  terms: StudyTerm[];
  questions: QuizQuestion[];
}

const SUBJECTS: SubjectData[] = [
  {
    id: 'math',
    name: '数学',
    shortName: '数',
    accentBg: 'bg-blue-50',
    accentText: 'text-blue-700',
    accentBorder: 'border-blue-200',
    summary: '正負の数・文字式・方程式・関数・図形の証明と三平方の定理まで重要単元を整理できます。',
    terms: [
      { id: 'm1', grade: '中1', term: '反比例の一般式', answer: 'y = a / x（aは比例定数）', note: 'x と y の積 xy が常に一定の値 a になる関係。グラフは双曲線。' },
      { id: 'm2', grade: '中1', term: 'おうぎ形の弧の長さ', answer: 'l = 2πr × (中心角 / 360)', note: '円周 2πr に中心角の割合を掛ける。面積は πr² × (中心角 / 360)。' },
      { id: 'm3', grade: '中2', term: '一次関数の一般式', answer: 'y = ax + b', note: 'a は傾き（変化の割合）、b は切片（x=0のときのyの値）。' },
      { id: 'm4', grade: '中2', term: '三角形の内角と外角', answer: '1つの外角 = 隣り合わない2つの内角の和', note: '多角形の外角の和はどんな多角形でも常に 360°。' },
      { id: 'm5', grade: '中3', term: '二次方程式の解の公式', answer: 'x = (-b ± √(b² - 4ac)) / 2a', note: 'ax² + bx + c = 0 (a ≠ 0) のとき必ず使える公式。' },
      { id: 'm6', grade: '中3', term: '三平方の定理', answer: 'a² + b² = c²（cは斜辺）', note: '直角三角形の直角をはさむ2辺を a, b、斜辺を c とする。' },
    ],
    questions: [
      {
        id: 'mq1',
        grade: '中1',
        prompt: '方程式 3x - 7 = 2x + 5 の解 x はどれか。',
        choices: ['x = -2', 'x = 2', 'x = 12', 'x = -12'],
        answerIndex: 2,
        explanation: '2x を左辺へ、-7 を右辺へ移項すると 3x - 2x = 5 + 7 より x = 12 になります。',
      },
      {
        id: 'mq2',
        grade: '中2',
        prompt: '一次関数 y = -2x + 5 について、x の値が 1 から 4 まで増加するときの y の増加量はどれか。',
        choices: ['-6', '-3', '3', '6'],
        answerIndex: 0,
        explanation: '変化の割合は -2。x の増加量は 4 - 1 = 3 なので、y の増加量は (-2) × 3 = -6 です。',
      },
      {
        id: 'mq3',
        grade: '中2',
        prompt: '正八角形の1つの外角の大きさは何度か。',
        choices: ['36°', '45°', '60°', '135°'],
        answerIndex: 1,
        explanation: '多角形の外角の和は常に 360° です。正八角形なので 360° ÷ 8 = 45° となります。',
      },
      {
        id: 'mq4',
        grade: '中3',
        prompt: '二次方程式 x² - 5x + 6 = 0 の解はどれか。',
        choices: ['x = -2, -3', 'x = 2, 3', 'x = 1, 6', 'x = -1, 6'],
        answerIndex: 1,
        explanation: '左辺を因数分解すると (x - 2)(x - 3) = 0 となるため、解は x = 2, 3 です。',
      },
      {
        id: 'mq5',
        grade: '中3',
        prompt: '直角三角形で、直角をはさむ2辺が 5cm と 12cm のとき、斜辺の長さは何cmか。',
        choices: ['13cm', '14cm', '15cm', '17cm'],
        answerIndex: 0,
        explanation: '三平方の定理より c² = 5² + 12² = 25 + 144 = 169 = 13² なので 13cm です。',
      },
    ],
  },
  {
    id: 'english',
    name: '英語',
    shortName: '英',
    accentBg: 'bg-emerald-50',
    accentText: 'text-emerald-700',
    accentBorder: 'border-emerald-200',
    summary: '重要文法（be動詞・時制・助動詞・不定詞・動名詞・現在完了・関係代名詞）を確認できます。',
    terms: [
      { id: 'e1', grade: '中1', term: '現在進行形の形', answer: 'be動詞 + 動詞のing形', note: '「〜しているところだ」を表す。疑問文は be動詞を前に出す。' },
      { id: 'e2', grade: '中1', term: '三人称単数現在の s', answer: '主語が I / You 以外の単数で現在の文', note: '動詞の語尾に s または es を付け、疑問文・否定文は does / does not を使う。' },
      { id: 'e3', grade: '中2', term: '不定詞の3用法', answer: '名詞的（〜こと）/ 形容詞的（〜ための）/ 副詞的（〜ために）', note: 'to + 動詞の原形。文の中での働きで見分ける。' },
      { id: 'e4', grade: '中2', term: '比較級と最上級', answer: '-er than ... / the -est (in/of ...)', note: '長い単語は more ... / the most ... を使う。' },
      { id: 'e5', grade: '中3', term: '現在完了形の基本', answer: 'have / has + 過去分詞', note: '継続（ずっと〜）、経験（〜したことがある）、完了（〜したところ）の3意味。' },
      { id: 'e6', grade: '中3', term: '受け身（受動態）', answer: 'be動詞 + 過去分詞 (+ by ...)', note: '「〜される」を表す。時制に応じて be動詞を変化させる。' },
    ],
    questions: [
      {
        id: 'eq1',
        grade: '中1',
        prompt: '次の文の (   ) に入る最も適切な語を選びなさい。\nKen (   ) soccer every Sunday.',
        choices: ['play', 'plays', 'playing', 'played'],
        answerIndex: 1,
        explanation: '主語 Ken は三人称単数で、every Sunday（毎週日曜日）から現在の習慣を表すため plays を選びます。',
      },
      {
        id: 'eq2',
        grade: '中2',
        prompt: '「私は英語を勉強するために図書館へ行きました。」に合う表現はどれか。\nI went to the library (   ) English.',
        choices: ['study', 'studying', 'to study', 'studied'],
        answerIndex: 2,
        explanation: '「〜するために」という目的を表す不定詞の副詞的用法（to + 動詞の原形）を使います。',
      },
      {
        id: 'eq3',
        grade: '中2',
        prompt: '「あなたは明日、忙しくなりますか。」の疑問文として正しいものはどれか。',
        choices: [
          'Are you busy tomorrow?',
          'Do you be busy tomorrow?',
          'Will you be busy tomorrow?',
          'Were you busy tomorrow?',
        ],
        answerIndex: 2,
        explanation: '未来の文では助動詞 will の後ろに動詞の原形 be を続けます。',
      },
      {
        id: 'eq4',
        grade: '中3',
        prompt: '「私は3年間ずっと京都に住んでいます。」の文として正しいものはどれか。',
        choices: [
          'I have lived in Kyoto for three years.',
          'I am living in Kyoto since three years.',
          'I lived in Kyoto for three years ago.',
          'I have living in Kyoto for three years.',
        ],
        answerIndex: 0,
        explanation: '現在完了形の継続用法（have + 過去分詞）と期間を表す for + 数値を使います。',
      },
      {
        id: 'eq5',
        grade: '中3',
        prompt: '「この部屋は毎日掃除されます。」を表す受動態の文で空欄に入るのはどれか。\nThis room is (   ) every day.',
        choices: ['clean', 'cleaning', 'cleans', 'cleaned'],
        answerIndex: 3,
        explanation: '受動態は「be動詞 + 過去分詞」なので cleaned を選びます。',
      },
    ],
  },
  {
    id: 'japanese',
    name: '国語',
    shortName: '国',
    accentBg: 'bg-amber-50',
    accentText: 'text-amber-700',
    accentBorder: 'border-amber-200',
    summary: '口語文法・敬語・古文の歴史的仮名遣い・漢文の返り点・表現技法をまとめて確認できます。',
    terms: [
      { id: 'j1', grade: '中1', term: '活用のない自立語', answer: '名詞・副詞・連体詞・接続詞・感動詞', note: '主語になるのが名詞、用言を修飾するのが副詞、体言を修飾するのが連体詞。' },
      { id: 'j2', grade: '中1', term: '文の成分（5種類）', answer: '主語・述語・修飾語・接続語・独立語', note: '述語は文末にあり、まず述語を見つけてから主語を探すと整理しやすい。' },
      { id: 'j3', grade: '中2', term: '敬語の3分類', answer: '尊敬語・謙譲語・丁寧語', note: '動作の相手を高めるのが尊敬語、自分がへりくだるのが謙譲語。' },
      { id: 'j4', grade: '中2', term: '歴史的仮名遣いの法則', answer: '語中・語尾のハ行はワ行で読む', note: '例：「てふてふ」→「ちょうちょう」、「思ふ」→「おもう」。' },
      { id: 'j5', grade: '中3', term: '漢文のレ点と一二点', answer: 'レ点はすぐ下から1字戻る / 一二点は二から一へ戻る', note: 'レ点と一二点の両方がある場合は、下から順に追う。' },
      { id: 'j6', grade: '中3', term: '俳句・短歌の表現技法', answer: '体言止め・倒置法・擬人法・比喩（直喩/暗喩）', note: '俳句は五・七・五で季語を含むのが基本（無季俳句を除く）。' },
    ],
    questions: [
      {
        id: 'jq1',
        grade: '中1',
        prompt: '次の文のうち、副詞が含まれているものはどれか。',
        choices: [
          '静かな森を歩く。',
          '大きな犬が走る。',
          'とても美しい花が咲いた。',
          'あの山は高い。',
        ],
        answerIndex: 2,
        explanation: '「とても」は下の「美しい（形容詞＝用言）」を修飾しているため副詞です。',
      },
      {
        id: 'jq2',
        grade: '中2',
        prompt: '「先生がおっしゃいました。」の下線部「おっしゃる」はどの敬語か。',
        choices: ['尊敬語', '謙譲語', '丁寧語', '美化語'],
        answerIndex: 0,
        explanation: '動作の主体である先生を高めているため「言う」の尊敬語です。（謙譲語は「申す」）',
      },
      {
        id: 'jq3',
        grade: '中2',
        prompt: '歴史的仮名遣い「けふ（今日）」の現代仮名遣いとして正しいものはどれか。',
        choices: ['けう', 'きょう', 'けお', 'きゅう'],
        answerIndex: 1,
        explanation: '語尾の「ふ」→「う」、「けう」は拗音「きょう」と発音します。',
      },
      {
        id: 'jq4',
        grade: '中3',
        prompt: '「古池や 蛙飛びこむ 水の音」で使われている主な表現技法はどれか。',
        choices: ['倒置法', '体言止め', '反語', '対句'],
        answerIndex: 1,
        explanation: '句末が名詞「音（体言）」で終わっているため体言止めです。',
      },
    ],
  },
  {
    id: 'science',
    name: '理科',
    shortName: '理',
    accentBg: 'bg-violet-50',
    accentText: 'text-violet-700',
    accentBorder: 'border-violet-200',
    summary: '物質・気体・光と音・電流（オームの法則）・化学反応式・生物の細胞・天体まで網羅します。',
    terms: [
      { id: 'sc1', grade: '中1', term: '密度を求める公式', answer: '密度 (g/cm³) = 質量 (g) ÷ 体積 (cm³)', note: '物質の種類によって固有の値をもつ。水の密度は約 1.00 g/cm³。' },
      { id: 'sc2', grade: '中1', term: '地震の P波 と S波', answer: 'P波：速い（初期微動）/ S波：遅い（主要動）', note: '到着時刻の差が「初期微動継続時間」で、震源距離に比例する。' },
      { id: 'sc3', grade: '中2', term: 'オームの法則', answer: '電圧 (V) = 電流 (A) × 抵抗 (Ω)', note: '直列回路は電流一定、並列回路は電圧一定になる。' },
      { id: 'sc4', grade: '中2', term: '質量保存の法則', answer: '化学変化の前後で物質全体の質量は変わらない', note: '気体が発生する場合も、発生した気体を含めた全体の質量は一定。' },
      { id: 'sc5', grade: '中3', term: '仕事と仕事率の単位', answer: '仕事：J（ジュール） = N × m / 仕事率：W（ワット） = J ÷ s', note: '動滑車を使うと力は半分になるが、ひく距離が2倍になるため仕事の大きさは同じ。' },
      { id: 'sc6', grade: '中3', term: '金星の見え方（内惑星）', answer: '明けの明星（東の空）/ よいの明星（西の空）', note: '地球より内側を公転するため、真夜中に見えることはない。' },
    ],
    questions: [
      {
        id: 'sq1',
        grade: '中1',
        prompt: '質量 54g、体積 20cm³ の金属の密度は何 g/cm³ か。',
        choices: ['0.37 g/cm³', '2.7 g/cm³', '3.7 g/cm³', '7.4 g/cm³'],
        answerIndex: 1,
        explanation: '密度 = 質量 ÷ 体積 = 54 ÷ 20 = 2.7 g/cm³（アルミニウムの密度）です。',
      },
      {
        id: 'sq2',
        grade: '中2',
        prompt: '抵抗 15Ω の電熱線に 6V の電圧を加えたとき、流れる電流は何Aか。',
        choices: ['0.25 A', '0.4 A', '2.5 A', '90 A'],
        answerIndex: 1,
        explanation: 'オームの法則より 電流 = 電圧 ÷ 抵抗 = 6 ÷ 15 = 0.4 A です。',
      },
      {
        id: 'sq3',
        grade: '中2',
        prompt: 'ヒトの血液中で、酸素を全身の細胞へ運ぶ働きをもつ成分はどれか。',
        choices: ['白血球', '血小板', '赤血球', '血しょう'],
        answerIndex: 2,
        explanation: '赤血球に含まれるヘモグロビンが酸素と結びついて全身へ運びます。',
      },
      {
        id: 'sq4',
        grade: '中3',
        prompt: 'ある星が午後9時に南の空に見えた。1か月後の同じ時刻にはどの方角に見えるか。',
        choices: ['東寄り', '西寄り', '同じ南', '天頂'],
        answerIndex: 1,
        explanation: '地球の公転による年周運動のため、同じ時刻の星は1か月あたり約30°ずつ西へ動いて見えます。',
      },
    ],
  },
  {
    id: 'social',
    name: '社会',
    shortName: '社',
    accentBg: 'bg-indigo-50',
    accentText: 'text-indigo-700',
    accentBorder: 'border-indigo-200',
    summary: '世界・日本の地理、日本史の重要年代と時代区分、公民の憲法・三権分立を整理できます。',
    terms: [
      { id: 'so1', grade: '中1', term: '日本の本初子午線と標準時子午線', answer: '東経135度（兵庫県明石市などを通る）', note: '世界標準時（経度0度・ロンドン）との時差はちょうど +9時間。' },
      { id: 'so2', grade: '中1', term: '扇状地と三角州の違い', answer: '扇状地（山麓・水はけ良い果樹園）/ 三角州（河口・水田）', note: '川が山地から平地へ出る場所が扇状地、海へ注ぐ場所が三角州。' },
      { id: 'so3', grade: '中2', term: '大化の改新（645年）', answer: '中大兄皇子・中臣鎌足による公地公民制への改革', note: '蘇我氏を倒し、唐の制度にならった律令国家の基礎をつくった。' },
      { id: 'so4', grade: '中2', term: '明治維新の三大改革', answer: '学制（1872年）・徴兵令（1873年）・地租改正（1873年）', note: '富国強兵・殖産興業・文明開化が進められた。' },
      { id: 'so5', grade: '中3', term: '日本国憲法の三大原則', answer: '国民主権・基本的人権の尊重・平和主義', note: '1946年11月3日公布、1947年5月3日施行。' },
      { id: 'so6', grade: '中3', term: '日本の三権分立', answer: '国会（立法権）・内閣（行政権）・裁判所（司法権）', note: '権力の集中を防ぎ、お互いに抑制と均衡（チェック＆バランス）を保つ仕組み。' },
    ],
    questions: [
      {
        id: 'soq1',
        grade: '中1',
        prompt: '日本の標準時子午線（東経135度）とイギリスのロンドン（経度0度）の時差は何時間か。',
        choices: ['6時間', '8時間', '9時間', '12時間'],
        answerIndex: 2,
        explanation: '経度15度につき1時間の時差があるため、135 ÷ 15 = 9時間（日本が9時間進んでいる）となります。',
      },
      {
        id: 'soq2',
        grade: '中2',
        prompt: '1192年（または1185年）に鎌倉幕府を開き、武家政治を始めた人物は誰か。',
        choices: ['平清盛', '源頼朝', '足利尊氏', '織田信長'],
        answerIndex: 1,
        explanation: '源頼朝が守護・地頭を置いて全国を支配し、1192年に征夷大将軍に任じられました。',
      },
      {
        id: 'soq3',
        grade: '中2',
        prompt: '江戸幕府の第3代将軍・徳川家光が定めた、大名に1年おきに江戸と領地を往復させた制度はどれか。',
        choices: ['楽市・楽座', '太閤検地', '参勤交代', '五人組'],
        answerIndex: 2,
        explanation: '参勤交代により大名の財力を消耗させ、幕府への反抗を防ぎました。',
      },
      {
        id: 'soq4',
        grade: '中3',
        prompt: '「国権の最高機関」であり、国の唯一の立法機関と憲法で定められているものはどれか。',
        choices: ['内閣', '最高裁判所', '国会', '会計検査院'],
        answerIndex: 2,
        explanation: '日本国憲法第41条で「国会は、国権の最高機関であつて、国の唯一の立法機関である」と定められています。',
      },
    ],
  },
];

const SUBJECT_ICONS: Record<SubjectId, typeof Calculator> = {
  math: Calculator,
  english: Languages,
  japanese: ScrollText,
  science: FlaskConical,
  social: Globe2,
};

interface StudyPortalProps {
  apiBaseUrl: string;
  onLoginSuccess: (token: string) => void;
}

export function StudyPortal({ apiBaseUrl, onLoginSuccess }: StudyPortalProps) {
  const [activeSubjectId, setActiveSubjectId] = useState<SubjectId>('math');
  const [gradeFilter, setGradeFilter] = useState<'all' | '中1' | '中2' | '中3'>('all');
  const [redSheetOn, setRedSheetOn] = useState(false);
  const [revealedTermIds, setRevealedTermIds] = useState<Record<string, boolean>>({});
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});

  // Study timer (25 min default)
  const [timerSeconds, setTimerSeconds] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Login modal state
  const [loginOpen, setLoginOpen] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  useEffect(() => {
    document.title = '中学・学習サイト';
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const activeSubject = useMemo(
    () => SUBJECTS.find((s) => s.id === activeSubjectId) ?? SUBJECTS[0],
    [activeSubjectId],
  );

  const visibleTerms = useMemo(
    () =>
      activeSubject.terms.filter(
        (t) => gradeFilter === 'all' || t.grade === gradeFilter,
      ),
    [activeSubject, gradeFilter],
  );

  const visibleQuestions = useMemo(
    () =>
      activeSubject.questions.filter(
        (q) => gradeFilter === 'all' || q.grade === gradeFilter,
      ),
    [activeSubject, gradeFilter],
  );

  const totalAnswered = Object.keys(selectedAnswers).length;
  const totalCorrect = SUBJECTS.flatMap((s) => s.questions).filter(
    (q) => selectedAnswers[q.id] === q.answerIndex,
  ).length;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const pw = passwordInput;
    if (!pw) {
      setLoginError('パスワードを入力してください。');
      return;
    }

    setLoggingIn(true);
    setLoginError('');
    try {
      const targetUrl = buildApiUrl('/api/auth/login', apiBaseUrl);
      let res = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw }),
      });
      if (res.status === 404 && apiBaseUrl.trim()) {
        res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pw }),
        });
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token) {
        setLoginError(data.error || '認証に失敗しました。');
        return;
      }
      setPasswordInput('');
      setLoginOpen(false);
      onLoginSuccess(data.token);
    } catch {
      setLoginError('サーバーとの通信に失敗しました。');
    } finally {
      setLoggingIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-slate-900 flex flex-col">
      {/* Study Portal Header matching clean Japanese junior-high learning portal */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
                中学・学習サイト
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                中学校5教科 要点整理＆確認ドリル（中1〜中3対応）
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              <span>{formatTimer(timerSeconds)}</span>
              <button
                type="button"
                onClick={() => setTimerRunning((v) => !v)}
                className="text-blue-700 hover:text-blue-900 font-sans font-medium"
              >
                {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setTimerSeconds(25 * 60);
                }}
                aria-label="タイマーリセット"
                className="text-slate-500 hover:text-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setLoginError('');
                setPasswordInput('');
                setLoginOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5 text-slate-600" />
              ログイン
            </button>
          </div>
        </div>

        {/* Subject Navigation Bar */}
        <div className="border-t border-slate-100 bg-slate-50/70">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {SUBJECTS.map((subj) => {
                const Icon = SUBJECT_ICONS[subj.id];
                const active = subj.id === activeSubjectId;
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => setActiveSubjectId(subj.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {subj.name}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {(['all', '中1', '中2', '中3'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGradeFilter(g)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    gradeFilter === g
                      ? 'bg-slate-800 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {g === 'all' ? '全学年' : g}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* Subject Overview + Score Summary */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-2.5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className={`inline-flex items-center justify-center w-8 h-8 rounded-lg font-bold text-sm border ${activeSubject.accentBg} ${activeSubject.accentText} ${activeSubject.accentBorder}`}
                >
                  {activeSubject.shortName}
                </span>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                  中学 {activeSubject.name}の重要単元・演習問題
                </h1>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">{activeSubject.summary}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">学習進捗（全教科合計）</span>
              <BookOpen className="w-4 h-4 text-blue-600" />
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {totalCorrect} <span className="text-sm font-normal text-slate-500">/ {totalAnswered} 問正解</span>
              </div>
              {totalAnswered > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAnswers({})}
                  className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap"
                >
                  やり直す
                </button>
              )}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{
                  width: `${totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        </section>

        {/* Key Formulas & Terms with Red-Sheet Conceal Mode */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">
              {activeSubject.name}の重要ポイント・公式カード
            </h2>
            <button
              type="button"
              onClick={() => {
                setRedSheetOn((v) => !v);
                setRevealedTermIds({});
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                redSheetOn
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {redSheetOn ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {redSheetOn ? '赤シート ON（クリックで解答表示）' : '赤シートで暗記する'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleTerms.map((item) => {
              const hidden = redSheetOn && !revealedTermIds[item.id];
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (!redSheetOn) return;
                    setRevealedTermIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                  }}
                  className={`rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-sm ${
                    redSheetOn ? 'cursor-pointer hover:border-blue-300' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{item.term}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      {item.grade}
                    </span>
                  </div>
                  <div
                    className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                      hidden
                        ? 'bg-rose-600 text-rose-600 select-none'
                        : 'bg-blue-50/80 text-blue-900'
                    }`}
                  >
                    {item.answer}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.note}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Interactive Practice Quiz */}
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">
            確認テスト（クリックですぐに採点）
          </h2>

          <div className="space-y-4">
            {visibleQuestions.map((q, idx) => {
              const chosen = selectedAnswers[q.id];
              const answered = chosen !== undefined;
              const isCorrect = answered && chosen === q.answerIndex;

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                        問題 {idx + 1} · {q.grade}
                      </span>
                      <p className="text-sm sm:text-base font-semibold text-slate-900 whitespace-pre-line leading-relaxed pt-1">
                        {q.prompt}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.choices.map((choice, cIdx) => {
                      const isThisChosen = chosen === cIdx;
                      const isRightChoice = q.answerIndex === cIdx;
                      let btnStyle =
                        'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-blue-50 hover:border-blue-300';
                      if (answered) {
                        if (isRightChoice) {
                          btnStyle = 'border-emerald-400 bg-emerald-50 text-emerald-900 font-semibold';
                        } else if (isThisChosen) {
                          btnStyle = 'border-rose-400 bg-rose-50 text-rose-900';
                        } else {
                          btnStyle = 'border-slate-200 bg-white text-slate-400';
                        }
                      }

                      return (
                        <button
                          key={choice}
                          type="button"
                          onClick={() =>
                            setSelectedAnswers((prev) => ({ ...prev, [q.id]: cIdx }))
                          }
                          className={`rounded-lg border px-4 py-2.5 text-left text-sm transition-colors flex items-center justify-between gap-2 ${btnStyle}`}
                        >
                          <span>
                            {cIdx + 1}. {choice}
                          </span>
                          {answered && isRightChoice && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                          {answered && isThisChosen && !isRightChoice && (
                            <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {answered && (
                    <div
                      className={`rounded-lg border px-4 py-3 text-xs sm:text-sm leading-relaxed ${
                        isCorrect
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                          : 'border-amber-200 bg-amber-50/70 text-slate-800'
                      }`}
                    >
                      <span className="font-bold mr-2">
                        {isCorrect ? '正解！' : `不正解（正解: ${q.answerIndex + 1}）`}
                      </span>
                      {q.explanation}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        中学・学習サイト — 基礎定着・定期テスト対策ドリル
      </footer>

      {/* Hintless Login Modal */}
      {loginOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => {
            if (!loggingIn) setLoginOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">ログイン</h2>
              <button
                type="button"
                onClick={() => setLoginOpen(false)}
                disabled={loggingIn}
                aria-label="閉じる"
                className="rounded-md p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="portal-login-pw" className="block text-xs font-medium text-slate-700">
                  パスワード
                </label>
                <input
                  id="portal-login-pw"
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                />
              </div>

              {loginError && (
                <p className="text-xs text-rose-600 font-medium">{loginError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setLoginOpen(false)}
                  disabled={loggingIn}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={loggingIn}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loggingIn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  ログイン
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
