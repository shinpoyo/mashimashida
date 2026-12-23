import { describe, expect, test } from 'bun:test';
import { DEFAULT_PLAYER_NAME, PLAYER_NAME_MAX } from '../src/data/playerPresets';
import { checkName, cleanName, safeName, type NameProblem } from '../src/engine/playerName';
import { CONTACT_WORDS, NG_WORDS, OK_WORDS, STAFF_WORDS } from '../src/engine/playerNameWords';

/** 1行に「 / 」区切りで並べた名前 */
const list = (s: string) => s.trim().split(/\s*\n\s*| \/ /);
/** 登録するときと同じ順（整えてから調べる） */
const check = (raw: string) => checkName(cleanName(raw, DEFAULT_PLAYER_NAME));
/** 期待と違った名前だけを集める（失敗したとき、どの名前か分かるように） */
const wrong = (names: string[], want: NameProblem | null) => names.filter((n) => check(n) !== want);

describe('使えない名前', () => {
  test('いやな言葉', () => {
    expect(wrong(list(`
      うんこ / おちんちん / おまんこ / セックス / えっちマン / 巨乳 / 電マ / クソビッチ
      死ね / お前しね / おまえしね / 早くしね / みんなしね / 店主死ね / お前氏ね / 店長殺す / ころすぞ / 首吊り / キチガイ / 障害者 / 朝鮮人
      ナチス / ヒトラー / 覚醒剤 / fuck / FUCK YOU / SexMachine / nigger / kys / chinko / 씨발 / 傻逼 / 🖕 / 卐
    `), 'word')).toEqual([]);
  });

  test('ごまかして書いた、いやな言葉', () => {
    expect(wrong(list(`
      う ん こ / う・ん・こ / う★ん★こ / うーんこ / うぅんこ / うんんこ / ｳﾝｺ / か゛いじ / き ち が い
      う○こ / ち●コ / セ○クス / S○X / f**k / s**t / まnこ / まoこ / おっπ / 工口 / 工ッ千 / オナ二ー / マソコ / タヒね / 夕ヒね
      f u c k / f.u.c.k / fuuuuck / sh1t / $hit / a$$ / b!tch / うんko / n1gg3r / fück / fuсk / ｆｕｃｋ / 𝕗𝕦𝕔𝕜 / 🅵🆄🅲🅺 / 🇸🇪🇽 / f̶u̶c̶k̶
      う\u200bん\u200bこ / う\u2800ん\u3164こ / し\u00adね / \u202eうんこ
    `), 'word')).toEqual([]);
  });

  test('URL・連絡先', () => {
    expect(wrong(list(`
      http://a.b / https://x / www.example.com / example.com / ｅｘａｍｐｌｅ．ｃｏｍ / example。com / example . com / ラーメン.jp
      t.me/abc / youtu.be/abc / a@b.co / 090-1234-5678 / ０９０１２３４５６７８ / +819012345678 / discord:abc / LINE:taro123 / LINE交換しよ / LINE ID abc / 闇バイト
    `), 'contact')).toEqual([]);
  });

  test('運営や公式のふり', () => {
    expect(wrong(list(`
      運営 / マシマシ打運営 / 運 営 / うんえい / 公式 / マシマシ打公式 / 管理人 / admin / Admin / Taro_admin / аdmin / ADMINISTRATOR / Official
    `), 'staff')).toEqual([]);
  });

  test('読めない文字の並び・枠からはみ出す飾り', () => {
    expect(wrong(list('хуй пизда / ควย / كس امك / z̷̨̛̈́a̷̡̽́l̶̢͋̀g̸̢̽́o̵̢͋̾'), 'chars')).toEqual([]);
  });
});

describe('使ってよい名前', () => {
  test('いやな言葉と形が似ているだけの名前', () => {
    expect(wrong(list(`
      もやしネギ / シネマ好き / 推しね / 美味しね / 必死ね / 死ねない男 / 燃えろ!! / 教えろ / ピエロ / エロイムエッサイム / えつろう
      パチンコ好き / カチンコチン / うーんこってり / けんちん汁 / うんちく王 / 運賃 / きんたまご / 金玉ねぎ / まんげつ / 飯テロ / 大ヒットラーメン / 瞬殺スープ / 大麻婆豆腐 / 麻薬卵 / 大便利
      しゃぶしゃぶ中毒 / 朝鮮人参 / 支那そば / 殺人的な盛り / 秒殺する / 性格よし / 女性交流会 / ホモ・サピエンス / エッチング / スケッチ / あ、なるほど
      フェラーリ / カフェラテ / ジョコビッチ / 背脂びっちり / アドリアヌス / おかまいなく / 浦和レッズ / ガイジン / 遊びっこ / スペルマスター
      山下 / Yamashita / yoshito / Essex / Dickinson / Hitchcock / grape / therapist / document / class / analog / JAPAN / Junko / pachinko
      Taro_JP / Mr.Ramen / No.1 / taro.y / Taro@大阪 / A55 / 4545 / 1234567890 / 0000000000 / 4年2組 / 2024年1月1日 / 非公式ファン / Official髭男dism
    `), null)).toEqual([]);
  });

  test('絵文字・顔文字・外国の名前', () => {
    expect(wrong(list(`
      🍜 / 🇯🇵太郎 / ❤️ / ★☆けんた☆★ / †漆黒の堕天使† / ꧁༺太郎༻꧂ / 卍丸 / ○○太郎 / ラーメン○郎 / カレー×ラーメン
      (´・ω・\`) / ٩( ᐛ )و / ( ﾟДﾟ)ｳﾏｰ / ʕ•ᴥ•ʔ / ( ͡° ͜ʖ ͡°) / ლ(╹◡╹ლ) / ｷﾀ━━(ﾟ∀ﾟ)━━!!
      𠮷野家 / 髙橋 / José / Müller / Łukasz / Ångström / 지민 / 라면ㅋㅋㅋㅋ / 王小明 / ᴛᴀʀᴏ / 𝓣𝓪𝓻𝓸 / Ｔａｒｏ
    `), null)).toEqual([]);
  });

  test('2026-12-23 の全国番付に出ていた名前（ナチスを除く）', () => {
    expect(wrong(list(`
      (´Д\` ) / 六条悟 / マシマシ打 / ｲｷｽｷﾞ / 朝鮮民主主義人民共和国 / ソビエト社会主義共和国連邦 / 名無しの常連客 / ヌッコ / らりるれろ先生
      アホです！イエ〜〜 / ほか弱すぎ / トマトラーメン / ラーメン大好き / 黒板 / kumaaaaaaaaaaaaa / ﾄﾞｳﾊﾞﾝｾﾝﾅﾅﾋｬｸ / はる / はると
      味噌派です ＜・＿・＞ / ラーメン大好き常連 / カーめカーめ / 🎲いれいすちゃん🎲 / 🎲いれりすちゃん。🎲❦ / 名無しのなっちゃん
      名無しのゴンベさん / 名魔 / 野菜ラーメン大好きすぎる！！
    `), null)).toEqual([]);
  });
});

describe('言葉の表', () => {
  const words = (s: string) => s.trim().split(/\s+/).map((w) => w.replace(/\|/g, ''));

  test('止める言葉は、書いたとおりの名前で必ず止まる', () => {
    expect(wrong(words(NG_WORDS), 'word')).toEqual([]);
    expect(wrong(words(CONTACT_WORDS), 'contact')).toEqual([]);
    expect(wrong(words(STAFF_WORDS), 'staff')).toEqual([]);
  });
  test('使ってよい言葉は、書いたとおりの名前で必ず通る', () => {
    expect(wrong(words(OK_WORDS), null)).toEqual([]);
  });
});

describe('名前を整える', () => {
  test('見えない文字を除き、空白をまとめ、16文字までにする', () => {
    expect(cleanName('  a\u0000b \n  c  ', 'x')).toBe('ab c');
    expect(cleanName('太\u200b郎\u202e\u2066', 'x')).toBe('太郎');
    expect(cleanName('🍜'.repeat(30), 'x')).toBe('🍜'.repeat(PLAYER_NAME_MAX));
    expect(cleanName('❤️', 'x')).toBe('❤️');
    expect(cleanName('太郎\ud83c', 'x')).toBe('太郎'); // 半分に切れた絵文字
  });
  test('目に見える字がなければ、名前なしとして扱う', () => {
    for (const raw of ['', '   ', '\u3000', '\u200b\u2060', '\u2800\u3164\uffa0\u115f', '\u0301', '\ufe0f', null, undefined, 1, {}, ['a']]) {
      expect(cleanName(raw, 'x')).toBe('x');
    }
  });
  test('前に登録された名前は、使えなければ「名無しの常連客」にする', () => {
    expect(safeName('ラーメン大好き')).toBe('ラーメン大好き');
    for (const raw of ['ナチス', 'う\u200bんこ', '', undefined]) expect(safeName(raw)).toBe(DEFAULT_PLAYER_NAME);
  });
});

test('とても長い名前や意地の悪い名前でも、すぐ終わる', () => {
  const start = performance.now();
  for (const unit of ['a', 'ち', 'ちー', 'ち○', 'お○まんこ', '5s$', 'ｶﾞ', '\u0301', '\ufdfa', '. ', '〇九']) {
    check(unit.repeat(200_000));
    for (let i = 0; i < 100; i++) checkName(unit.repeat(PLAYER_NAME_MAX));
  }
  expect(performance.now() - start).toBeLessThan(2000);
});
