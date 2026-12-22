import { describe, expect, test } from 'bun:test';
import { Typer, MultiTyper } from '../src/engine/romaji';
import { answersFor, makeCalls, MODES, DEFAULT_LV } from '../src/engine/calls';
import { lotScore, lotScoreMs, judgeRank } from '../src/engine/scoring';

const typeAll = (t: { input(k: string): boolean; done: boolean }, s: string) => [...s].every((k) => t.input(k)) && t.done;

describe('romaji Typer', () => {
  test.each([
    ['ニンニクマシ', 'ninnnikumashi'],
    ['ニンニクマシ', 'ninnnikumasi'],
    ['ニンニクマシ', 'nixnnikumashi'],
    ['チョモランマ', 'chomoranma'],
    ['チョモランマ', 'tyomoranma'],
    ['チョモランマ', 'cyomoranma'],
    ['ゼンマシ', 'zenmashi'],
    ['ゼンマシ', 'zennmasi'],
    ['ソノママデ', 'sonomamade'],
  ])('%s ← %s', (kana, input) => {
    expect(typeAll(new Typer(kana), input)).toBe(true);
  });

  test('IME と同じく ninniku は「にんいく」扱いで不正解', () => {
    expect(typeAll(new Typer('ニンニク'), 'ninniku')).toBe(false);
  });

  test('誤入力は false を返し進まない', () => {
    const t = new Typer('ヤサイ');
    expect(t.input('q')).toBe(false);
    expect(t.typed).toBe('');
    expect(typeAll(t, 'yasai')).toBe(true);
  });

  test('「ん」保留中の誤入力で状態が進まず、nn でも次子音でも続けられる', () => {
    const t1 = new Typer('ゼンマシ');
    expect(t1.input('z')).toBe(true);
    expect(t1.input('e')).toBe(true);
    expect(t1.input('n')).toBe(true);
    const doneBefore = t1.kanaDone;
    expect(t1.input('q')).toBe(false);
    expect(t1.kanaDone).toBe(doneBefore);
    expect(typeAll(t1, 'nmashi')).toBe(true);

    const t2 = new Typer('チョモランマ');
    expect(['c', 'h', 'o', 'm', 'o', 'r', 'a', 'n'].every((k) => t2.input(k))).toBe(true);
    expect(t2.input('z')).toBe(false);
    expect(typeAll(t2, 'ma')).toBe(true);
  });

  test('空文字や複数文字の入力は false を返す', () => {
    const t = new Typer('ヤサイ');
    expect(t.input('')).toBe(false);
    expect(t.input('ya')).toBe(false);
    expect(t.typed).toBe('');
  });

  test('MultiTyper は「ん」保留中の誤入力で候補を失わず、完了後に巻き戻らない', () => {
    const mt = new MultiTyper(['カンナ', 'カンパ']);
    expect(['k', 'a', 'n'].every((k) => mt.input(k))).toBe(true);
    expect(mt.input('q')).toBe(false);
    expect(typeAll(mt, 'npa')).toBe(true);

    const prefix = new MultiTyper(['ニンニクマシ', 'ニンニクマシヤサイ']);
    expect(typeAll(prefix, 'ninnnikumashi')).toBe(true);
    expect(prefix.input('y')).toBe(false);
    expect(prefix.done).toBe(true);
  });

  test('ガイド表示用の残りローマ字', () => {
    expect(new Typer('ヤサイマシ').rest()).toBe('yasaimashi');
  });
});

describe('採点・称号（scoring）', () => {
  test('lotScoreMs と lotScore は浮動小数点丸め誤差なく一致する', () => {
    expect(lotScoreMs(MODES.easy, 5, 1850)).toBe(5 * 10 + 56);
    expect(lotScoreMs(MODES.normal, 5, 2050)).toBe(5 * 10 + 62);
    expect(lotScore(MODES.normal, 5, 2.05)).toBe(lotScoreMs(MODES.normal, 5, 2050));
    expect(lotScoreMs(MODES.normal, 5, -500)).toBe(50);
  });

  test('judgeRank はロット乱し半数以上で強制ロット乱し、typingMs <= 0 でも安全', () => {
    const r = judgeRank(MODES.easy, { keys: 100, miss: 0, breaks: 4, typingMs: 10000 });
    expect(r.rank).toBe('ロット乱し');
    const zero = judgeRank(MODES.easy, { keys: 10, miss: 0, breaks: 0, typingMs: 0 });
    expect(zero.kps).toBe(0);
    expect(zero.rank).toBe('ロット乱し');
  });
});

describe('超ハードの正解判定', () => {
  test('順不同・ヤサイ省略・全マシを正解にする', () => {
    const lv = { yasai: 3, ninniku: 3, abura: 3, karame: 3 };
    const { answers } = answersFor(lv);
    expect(answers).toContain('ゼンマシ');
    expect(answers).toContain('カラメマシヤサイマシニンニクマシアブラマシ');
    expect(typeAll(new MultiTyper(answers), 'zenmasi')).toBe(true);
  });

  test('そのままの丼は「そのままで」', () => {
    const { answers } = answersFor(DEFAULT_LV);
    expect(answers).toContain('ソノママデ');
  });
});

describe('コール生成', () => {
  test.each(Object.keys(MODES))('%s: ロット数ぶん生成され、すべて打鍵可能', (m) => {
    const cfg = MODES[m as keyof typeof MODES];
    const calls = makeCalls(cfg);
    expect(calls.length).toBe(cfg.lots);
    for (const c of calls) {
      const t = new Typer(c.kana);
      expect(typeAll(t, t.rest())).toBe(true);
    }
  });
});
