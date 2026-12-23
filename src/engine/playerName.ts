/**
 * プレイヤー名の決まり。ブラウザ（常連カード）と全国番付のサーバー（worker/）が同じものを使う。
 *
 * - cleanName：見えない文字を除くなど、登録できる形に整える
 * - checkName：使ってよい名前かを調べる。使えないときは理由を返す
 * - safeName：前に登録された名前を出すときに使う。使えない名前なら「名無しの常連客」にする
 *
 * 画面での確認は、遊ぶ前に気づけるようにするためのもの。登録を止めるのはサーバーの役目。
 * 言葉の表は playerNameWords.ts。すり抜けた名前は、管理用 API で番付から隠す（docs/ranking.md）。
 */
import { DEFAULT_PLAYER_NAME, PLAYER_NAME_MAX } from '../data/playerPresets';
import { CONTACT_WORDS, NG_WORDS, OK_WORDS, STAFF_WORDS } from './playerNameWords';

/** 使えない理由：いやな言葉・URLや連絡先・運営のふり・使えない文字 */
export type NameProblem = 'word' | 'contact' | 'staff' | 'chars';

export const NAME_PROBLEM_TEXT: Record<NameProblem, string> = {
  word: '名前に使えない言葉が入っています',
  contact: '名前に URL や連絡先は入れられません',
  staff: '運営や公式とまちがえられる名前は使えません',
  chars: '名前に使えない文字が入っています',
};

// ---------- 整える ----------

/** 見えない文字（制御文字、幅のない文字、文字の向きを変える文字、点字の空白など）。絵文字の見た目を決める U+FE0E/FE0F は残す */
const INVISIBLE = /(?![\ufe0e\ufe0f])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{DI}\u2800\ufffc]/gu;

/** 登録・表示できる形に整える（見えない文字を除き、空白をまとめ、16文字まで） */
export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw
    .slice(0, 256) // とても長い文字列に時間をかけない
    .replace(INVISIBLE, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
  const name = [...s].slice(0, PLAYER_NAME_MAX).join('').trim();
  // 目に見える字が1つもなければ、名前なしとして扱う
  return /[^\s\p{M}]/u.test(name) ? name : fallback;
}

// ---------- 字の種類 ----------

/** mark は字に重ねる飾り、other はふだん使わない文字、空文字は記号・絵文字・空白 */
type Kind = 'hiragana' | 'katakana' | 'kanji' | 'latin' | 'hangul' | 'number' | 'mark' | 'other' | '';

/** 上から順に調べる */
const KINDS: [from: number, to: number, kind: Kind][] = [
  [0x3041, 0x3096, 'hiragana'],
  [0x30a1, 0x30fa, 'katakana'],
  [0x30fc, 0x30ff, 'katakana'], // ー を含む（間の ・ は記号）
  [0x4e00, 0x9fff, 'kanji'],
  [0x61, 0x7a, 'latin'],
  [0x41, 0x5a, 'latin'],
  [0x30, 0x39, 'number'],
  [0x00, 0xbf, ''],
  [0xc0, 0x2af, 'latin'],
  [0x300, 0x36f, 'mark'],
  [0x370, 0x3ff, 'latin'], // ギリシャ文字。顔文字によく使う
  [0x1100, 0x11ff, 'hangul'], // ㅋ などの部品（NFKC でここに集まる）
  [0x1d00, 0x1dbf, 'latin'], // ᴀ など、小さい大文字
  [0x1e00, 0x1eff, 'latin'],
  [0x20d0, 0x20ff, 'mark'],
  [0x2000, 0x2bff, ''],
  [0x2c60, 0x2c7f, 'latin'],
  [0x3005, 0x3007, 'kanji'], // 々〆〇
  [0x3099, 0x309a, 'mark'],
  [0x309d, 0x309f, 'hiragana'],
  [0x3000, 0x30a0, ''],
  [0xa720, 0xa7ff, 'latin'],
  [0xac00, 0xd7a3, 'hangul'],
  [0x3400, 0x4dbf, 'kanji'],
  [0xd800, 0xdfff, 'kanji'], // 𠮷 など、2つに分かれる漢字の片方
  [0xf900, 0xfaff, 'kanji'],
  [0xfe00, 0xfe0f, 'mark'],
  [0x13000, 0x1342f, ''], // 𓃠 など、絵のように使う文字
  [0x1f000, 0x1faff, ''],
  [0x20000, 0x3ffff, 'kanji'],
];

function kindOf(c: string): Kind {
  const code = c.codePointAt(0)!;
  for (const range of KINDS) if (range[0] <= code && code <= range[1]) return range[2];
  return /\p{L}/u.test(c) ? 'other' : /\p{M}/u.test(c) ? 'mark' : /\p{N}/u.test(c) ? 'number' : '';
}

/** 読めず確かめられない文字が3つ以上続く、または字に重ねる飾りが多くて枠からはみ出す */
function hasBadChars(name: string): boolean {
  let marks = 0;
  for (const c of name) {
    marks = kindOf(c) === 'mark' ? marks + 1 : 0;
    if (marks >= 3) return true;
  }
  let others = 0;
  for (const c of name.normalize('NFKC')) {
    const kind = kindOf(c);
    if (kind === 'mark') continue;
    others = kind === 'other' ? others + 1 : 0;
    if (others >= 3) return true;
  }
  return false;
}

// ---------- 調べる形にそろえる ----------

/** 形の似た字 → そろえる先の字 */
const LOOKALIKE = new Map<string, string>();
const lookalike = (from: string, to: string) => {
  const t = [...to];
  [...from].forEach((c, i) => LOOKALIKE.set(c, t[i]));
};
lookalike('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ', 'abcdefghijklmnopqrstuvwyz');
lookalike('АВСЕНІЈКМОРЅТУХавсԁеһіјкмоԛрѕтуѵԝх', 'abcehijkmopstyxabcdehijkmoqpstyvwx'); // キリル文字
lookalike('ΑΒΕΖΗΙΚΜΝΟΡΤΥΧαβγεηικμνορςτυχω', 'abezhikmnoptyxabyenikuvopstuxw'); // ギリシャ文字
lookalike('₳฿₵ĐɆ₣₲ⱧłɈ₭Ⱡ₥₦Ø₱ɊⱤ₴₮Ʉ₩ӾɎⱫıɑɡøđßƒ©®€£¥¢', 'abcdefghijklmnopqrstuwxyziagodbfcrelyc');
lookalike('ゐゑヰヱㄘㄎㄝㆥㆲㄦㄨㄌㄋㄑㄛ', 'いえイエちちせせエルメカろくこ'); // 後ろの11字は注音文字
LOOKALIKE.set('π', 'ぱい');
// 🅰 🅐 🇦 のような、囲みや旗の英字
for (const first of [0x1f170, 0x1f150, 0x1f1e6]) {
  for (let i = 0; i < 26; i++) LOOKALIKE.set(String.fromCodePoint(first + i), String.fromCharCode(97 + i));
}

/** 伏せ字に使われる記号 */
const HIDERS = '○〇◯●◎⚪⚫⭕❌✕✖✗✘×☓■□▢▣◻◼◽◾⬜⬛*';

/** 英字のかわりに使われる数字・記号。本物の英字と区別できるよう大文字にする（$ は s のかわりにしか使わないので小文字） */
const LEET: Record<string, string> = {
  '0': 'O', '1': 'I', '!': 'I', '|': 'I', '3': 'E', '4': 'A', '@': 'A', '5': 'S', $: 's', '6': 'G', '9': 'G', '7': 'T', '+': 'T', '8': 'B',
};

/** カタカナに見える漢字など（工口・オナ二ー・マソコ） */
const KANA_SHAPE: Record<string, string> = {
  工: 'エ', 口: 'ロ', 夕: 'タ', 力: 'カ', 二: 'ニ', 千: 'チ', 卜: 'ト', 才: 'オ', 十: 'ナ', 八: 'ハ', 匕: 'ヒ', 一: 'ー', 冫: 'ン', ソ: 'ン',
};

/**
 * 照らし合わせるための形にする。残るのは次の4つだけ。
 * 文字（英字は小文字）／数字・記号から直した英字（大文字）／伏せ字「○」／すき間「 」
 */
function toText(name: string): string {
  const s = name.normalize('NFKC').replace(/ (?=[\u3099\u309a])/g, '').normalize('NFC'); // 「か゛」を「が」に
  let text = '';
  let before = '';
  for (const c of s) {
    const kind = kindOf(c);
    if (kind === 'mark') continue;
    if (/[A-Z]/.test(c) && /[a-z]/.test(before)) text += ' '; // SexMachine を2語に分ける
    before = c;
    const same = LOOKALIKE.get(c);
    if (same) text += same;
    else if (kind === 'other' || HIDERS.includes(c)) text += '○';
    else if (kind === 'latin') text += c.normalize('NFD')[0].toLowerCase();
    else text += kind || c in LEET ? c : ' ';
  }
  return text
    .replace(/[a-z0-9@$!|+]*[a-z][a-z0-9@$!|+]*/g, (run) => run.replace(/[^a-z2]/g, (c) => LEET[c]))
    .replace(/[@$!|+]/g, ' ')
    .replace(/([ぁ-ゖァ-ヺー])n+(?![a-z])/gi, '$1ん') // まnこ
    .replace(/([ぁ-ゖァ-ヺー])[ox0](?![a-z\d])/gi, '$1○'); // まoこ
}

/** 数字や記号から直した英字か */
const isMade = (c: string) => c >= 'A' && c <= 'Z';

/** text の at 文字目の種類。空文字は「いつでも言葉の切れ目」 */
function kindAt(text: string, at: number): Kind {
  let i = at;
  while (text[i] === 'ー') i--; // のばし棒は前の字の仲間
  const c = text[i];
  return !c || isMade(c) ? '' : kindOf(c);
}

/** 字の種類が変わるところを、言葉の切れ目とみなす */
function isEdge(text: string, at: number): boolean {
  const next = kindAt(text, at);
  return !next || next !== kindAt(text, at - 1);
}

// ---------- 言葉の表 ----------

interface Word {
  /** 1文字ごとの、当たる字 */
  letters: string[];
  /** その字のあとに続いても読み飛ばす字（すき間・のばし・くり返し） */
  skips: string[];
  /** 終わりに付いていても、切れ目とみなす字（しねー、えろっ） */
  trail: string;
  /** 表の「|」 */
  head: boolean;
  tail: boolean;
  /** 最後の字が伏せてあってもよいか */
  lastHidden: boolean;
}
/** 1文字目 → その字で始まる言葉 */
type WordTable = Map<string, Word[]>;

const HIRAGANA = /[ぁ-ゖ]/;
const KATAKANA = /[ァ-ヺ]/;
const toKatakana = (c: string) => (HIRAGANA.test(c) ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c);

/** 表の1文字に当たる字 */
function variants(c: string): string {
  if (c === 'っ') return 'っッつツ';
  if (HIRAGANA.test(c)) return c + toKatakana(c);
  if (c === 'u') return 'uv';
  if (c === 'l') return 'lI';
  return c + (Object.values(LEET).find((x) => x.toLowerCase() === c) ?? '');
}

const VOWEL_ROWS: [small: string, row: string][] = [
  ['ぁァ', 'アカサタナハマヤラワガザダバパ'],
  ['ぃィ', 'イキシチニヒミリギジヂビピ'],
  ['ぅゥ', 'ウクスツヌフムユルグズヅブプ'],
  ['ぇェ', 'エケセテネヘメレゲゼデベペ'],
  ['ぉォ', 'オコソトノホモヨロヲゴゾドボポ'],
];
/** かなをのばす字（ち → ー・ぃ・ィ） */
function stretch(c: string): string {
  const kana = toKatakana(c);
  if (!KATAKANA.test(kana)) return '';
  return 'ー' + (VOWEL_ROWS.find(([, row]) => row.includes(kana))?.[0] ?? '');
}

function buildTable(source: string): WordTable {
  const table: WordTable = new Map();
  for (const entry of source.normalize('NFKC').trim().split(/\s+/)) {
    const chars = [...entry.replace(/\|/g, '')];
    const letters = chars.map(variants);
    const word: Word = {
      letters,
      // かなの1文字目だけは、くり返しをまとめない（大鎌「おおかま」を「おかま」と読まない）
      skips: chars.map((c, i) => ` ○${stretch(c)}${i === 0 && stretch(c) ? '' : letters[i]}`),
      trail: `${stretch(chars[chars.length - 1])}っッ`,
      head: entry.startsWith('|'),
      tail: entry.endsWith('|'),
      lastHidden: chars.length >= 4 && !/[a-z]/.test(chars[chars.length - 1]),
    };
    for (const c of letters[0]) table.set(c, [...(table.get(c) ?? []), word]);
  }
  return table;
}

const NG = buildTable(NG_WORDS);
const CONTACT = buildTable(CONTACT_WORDS);
const STAFF = buildTable(STAFF_WORDS);
const OK = buildTable(OK_WORDS);

/** すき間・のばし・くり返しを読み飛ばしながら、1文字ずつ合わせる。合えば終わりの位置、合わなければ -1 */
function readPlain({ letters, skips }: Word, text: string, at: number): number {
  let made = isMade(text[at]) ? 1 : 0;
  let i = at + 1;
  for (let k = 1; k < letters.length; k++) {
    while (i < text.length && !letters[k].includes(text[i])) {
      if (!skips[k - 1].includes(text[i])) return -1;
      i++;
    }
    if (i >= text.length) return -1;
    if (isMade(text[i])) made++;
    i++;
  }
  if (made * 2 > letters.length) return -1; // 数字や記号ばかりの並び（A55 など）は言葉とみなさない
  while (i < text.length && letters[letters.length - 1].includes(text[i])) i++;
  return i;
}

/** 伏せ字（ち○こ）。1文字目は見えていて、伏せてあるのは半分まで */
function readHidden({ letters, lastHidden }: Word, text: string, at: number): number {
  if (letters.length < 3) return -1;
  const last = letters.length - 1;
  let hidden = 0;
  for (let k = 1; k <= last; k++) {
    const c = text[at + k];
    if (c === '○' && (k < last || lastHidden)) hidden++;
    else if (!c || !letters[k].includes(c)) return -1;
  }
  return hidden > 0 && hidden * 2 <= letters.length ? at + letters.length : -1;
}

/**
 * text の at 文字目から word が始まっていれば、その終わりの位置を返す。なければ -1。
 * 言葉の切れ目は edges で見る（形の似た字を直す前の text）。
 */
function matchAt(word: Word, text: string, at: number, edges: string): number {
  let end = readPlain(word, text, at);
  if (end < 0) end = readHidden(word, text, at);
  if (end < 0 || (word.head && !isEdge(edges, at))) return -1;
  // 2文字のひらがなが漢字のすぐ後ろにあれば、送りがなとみなす（燃えろ、美味しね）
  if (word.letters.length === 2 && HIRAGANA.test(text[at]) && kindAt(edges, at - 1) === 'kanji') return -1;
  // 言葉の途中から始まって、次の言葉にまたがっている（アルゼンチン＋こうくう）
  const hit = text.slice(at, end);
  if (KATAKANA.test(toKatakana(text[at])) && HIRAGANA.test(hit) && KATAKANA.test(hit) && !isEdge(edges, at)) return -1;
  if (word.tail) {
    let next = end;
    while (next < text.length && word.trail.includes(text[next])) next++;
    if (!isEdge(edges, next)) return -1;
  }
  return end;
}

/** from〜to が、使ってよい言葉（OK_WORDS）の一部か */
function isOkWord(text: string, from: number, to: number, edges: string): boolean {
  for (let at = from; at >= 0; at--) {
    if (OK.get(text[at])?.some((word) => matchAt(word, text, at, edges) >= to)) return true;
  }
  return false;
}

function hasWord(table: WordTable, text: string, edges = text): boolean {
  for (let at = 0; at < text.length; at++) {
    for (const word of table.get(text[at]) ?? []) {
      const end = matchAt(word, text, at, edges);
      if (end >= 0 && !isOkWord(text, at, end, edges)) return true;
    }
  }
  return false;
}

// ---------- 調べる ----------

/** 絵や記号だけでいやな意味になるもの */
const BAD_SYMBOLS = /[🖕💩卐𓂸𓂹𓂺]/u;

const URL_LIKE =
  /https?:|:\/\/|www\.[a-z0-9]|[^\s.]\.(?:com|net|org|info|biz|jp|io|co|me|tv|gg|cc|ly|xyz|site|online|shop|store|app|dev|link|club|top|vip|live|page|blog|tokyo|us|uk|eu|cn|kr|tw|ru)(?![a-z0-9])|[a-z0-9]@[a-z0-9-]+\.[a-z]/;
/** URL の途中（youtu.be/abc）、サービス名と ID（LINE:abc） */
const LINK_LIKE = /[a-z0-9]\.[a-z]{2,}\/|(?:^|[^a-z])(?:line|ライン|らいん|カカオ|kakao|インスタ|insta|twitter|tiktok|skype)\s*(?:id)?\s*[:=@]\s*[a-z0-9]/;
const PHONE_LIKE = /(?:^|\D)(?:0|81)[1-9]\d{8,9}(?!\d)/;
const KANJI_DIGITS = '〇一二三四五六七八九';

function hasContact(name: string): boolean {
  const s = name.normalize('NFKC').toLowerCase().replace(/\s*[.。]\s*/g, '.');
  if (URL_LIKE.test(s) || LINK_LIKE.test(s)) return true;
  const digits = s.replace(/[〇一二三四五六七八九]/g, (c) => String(KANJI_DIGITS.indexOf(c))).replace(/[\s().・/‐-―−ー-]/g, '');
  return PHONE_LIKE.test(digits);
}

/** 使ってよい名前なら null、使えないなら理由を返す */
export function checkName(name: string): NameProblem | null {
  if (hasBadChars(name)) return 'chars';
  if (hasContact(name)) return 'contact';
  const text = toText(name);
  if (hasWord(CONTACT, text)) return 'contact';
  if (hasWord(STAFF, text)) return 'staff';
  if (BAD_SYMBOLS.test(name) || hasWord(NG, text)) return 'word';
  const shaped = text.replace(/[工口夕力二千卜才十八匕一冫ソ]/g, (c) => KANA_SHAPE[c]);
  return shaped !== text && hasWord(NG, shaped, text) ? 'word' : null;
}

/** 前に登録された名前を、出してよい形にする。使えない名前なら「名無しの常連客」 */
export function safeName(raw: unknown): string {
  if (raw === DEFAULT_PLAYER_NAME) return raw; // 番付の半分ほどがこの名前なので、サーバーの処理を軽くする
  const name = cleanName(raw, DEFAULT_PLAYER_NAME);
  return checkName(name) ? DEFAULT_PLAYER_NAME : name;
}
