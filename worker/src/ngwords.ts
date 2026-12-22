/**
 * 番付に載せる名前のチェック。完全ではないので、問題のある名前は管理用 API で非表示にする。
 * 比較は「全角半角・大文字小文字・カタカナひらがな・記号や空白」の違いをならしてから行う。
 */
const NG = [
  // 日本語（ひらがなに直した形で書く）
  'ちんこ', 'ちんぽ', 'まんこ', 'おまんこ', 'せっくす', 'ふぁっく', 'れいぷ', 'おなにー', 'ぱいずり', 'えろ',
  'しね', 'ころす', 'ころしてやる', 'きちがい', 'きもい', 'がいじ', 'ちょうせんじん',
  '死ね', '氏ね', '殺す', '殺害', '障害者', '池沼', '基地外', '在日', '売春', '強姦', '性器',
  // 英語
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'penis', 'vagina', 'porn', 'sex', 'rape', 'nigger', 'nigga',
  'faggot', 'retard', 'kys', 'killyourself', 'hitler', 'nazi',
  // 宣伝・誘導
  'http', 'www', '.com', '.net', '.jp', 'discord', 'line.me',
];

// 短い英語の NG ワード（一般語の部分文字列になりやすいため英字境界で判定する）
const BOUNDARY_WORDS = new Set(['sex', 'rape', 'kys']);

// 表示・判定の両方で取り除く不可視文字（制御文字・ゼロ幅文字・ソフトハイフン・点字空白・ハングルフィラー等）
const INVISIBLE_RE = /[\p{Cc}\p{Cf}\u00ad\u034f\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\u2800\u3164\ufeff]/gu;

export function normalizeForCheck(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(INVISIBLE_RE, '')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s_\-・･。、,.!！?？'"`~〜ー―—–─*\/]/g, (c) => (c === '.' ? '.' : ''));
}

export function hasNgWord(name: string): boolean {
  const n = normalizeForCheck(name);
  const compact = n.replace(/\./g, '');
  return NG.some((w) => {
    const nw = normalizeForCheck(w);
    // ドットを含むドメイン系（.com / .net / .jp / line.me）はドットを残した文字列でのみ照合する
    if (nw.includes('.')) return n.includes(nw);
    if (BOUNDARY_WORDS.has(nw)) {
      const re = new RegExp(`(?:^|[^a-z])${nw}(?:[^a-z]|$)`);
      return re.test(n) || re.test(compact);
    }
    return n.includes(nw) || compact.includes(nw);
  });
}

/** 表示用に整える（制御文字・不可視文字を除き、空白をまとめ、16文字まで） */
export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw
    .normalize('NFC')
    .replace(INVISIBLE_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].slice(0, 16).join('') || fallback;
}
