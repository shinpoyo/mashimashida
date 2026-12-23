import type { Database } from 'bun:sqlite';
import { beforeEach, describe, expect, test } from 'bun:test';
import { DEFAULT_PLAYER_NAME } from '../src/data/playerPresets';
import { MODES, makeCalls } from '../src/engine/calls';
import { makeRng } from '../src/engine/rng';
import { Typer } from '../src/engine/romaji';
import worker, { type Env } from '../worker/src/index';
import { fakeD1, newDb } from './fakeD1';

const SESSION = '11111111-1111-4111-8111-111111111111';
const PLAYER = '22222222-2222-4222-8222-222222222222';
const SEED = 777;

let db: Database;
/** Cloudflare のキャッシュのかわり。入れておくと、番付はこれを返す */
let cached: Response | undefined;

function call(path: string, body?: unknown): Promise<Response> {
  const req = new Request(`https://api.example${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return worker.fetch(req, { DB: fakeD1(db), ALLOWED_ORIGINS: '', IP_SALT: 'x' } as unknown as Env, { waitUntil() {} } as unknown as ExecutionContext);
}

/** お手本どおりに打った記録を、この名前で送る */
async function submit(name: unknown): Promise<any> {
  const lots = makeCalls(MODES.normal, makeRng(SEED)).map((c) => {
    const k = new Typer(c.kana).rest();
    return { k, t: [...k].map((_, i) => 400 + i * 150) };
  });
  return (await call('/v1/scores', { sessionId: SESSION, playerId: PLAYER, name, avatar: 'ramen', lots })).json();
}

async function board(): Promise<{ position: number; name: string; score: number }[]> {
  return ((await (await call('/v1/rankings?mode=normal&period=all')).json()) as any).entries;
}

beforeEach(() => {
  db = newDb();
  db.query('INSERT INTO sessions (id, seed, mode, penalty, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(SESSION, SEED, 'normal', 'none', 'x', Date.now() - 10 * 60 * 1000);
  cached = undefined;
  (globalThis as any).caches = { default: { match: async () => cached, put: async () => {}, delete: async () => true } };
});

describe('番付に登録するときの名前', () => {
  test('使えない名前は、画面を通さずに送ってもサーバーが断る', async () => {
    for (const name of ['うんこ', 'う\u200bんこ', '運営', 'example.com', 'z̷̨̛̈́a̷̡̽́l̶̢͋̀']) {
      const r = await submit(name);
      expect(r.ok).toBe(false);
      expect(r.reason).toBe('name');
      expect(r.message).toEndWith('常連カードで名前を変えてください');
    }
    expect(await board()).toEqual([]);
    // 断られたあとに名前を変えれば、同じ対局を登録できる
    expect((await submit('ラーメン大好き')).ok).toBe(true);
  });

  test('使える名前は、整えて登録する', async () => {
    expect((await submit('  太\u202e郎\u200b  ')).ok).toBe(true);
    expect((await board()).map((e) => e.name)).toEqual(['太郎']);
  });

  test('名前でないものが送られたら「名無しの常連客」で登録する', async () => {
    expect((await submit({ toString: 'うんこ' })).ok).toBe(true);
    expect((await board()).map((e) => e.name)).toEqual([DEFAULT_PLAYER_NAME]);
  });
});

describe('番付に出す名前', () => {
  test('前に登録された使えない名前は「名無しの常連客」と出す。順位と点数はそのまま', async () => {
    const add = (hash: string, name: string, score: number) => {
      db.query('INSERT INTO players (player_hash, name, avatar, updated_at) VALUES (?, ?, ?, 0)').run(hash, name, 'ramen');
      db.query("INSERT INTO scores (player_hash, mode, penalty, score, rank, kps, accuracy, created_at, day, week, month) VALUES (?, 'normal', 'none', ?, '麺神', 5, 99, 0, '', '', '')").run(hash, score);
    };
    add('a'.repeat(64), 'ナチス', 300);
    add('b'.repeat(64), 'ラーメン大好き', 200);
    expect((await board()).map((e) => [e.position, e.name, e.score])).toEqual([
      [1, DEFAULT_PLAYER_NAME, 300],
      [2, 'ラーメン大好き', 200],
    ]);
  });

  test('キャッシュから返すときも、ブラウザには15秒しか残させない', async () => {
    cached = new Response('{"entries":[]}', { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=14400' } });
    const res = await call('/v1/rankings?mode=normal&period=all');
    expect(res.headers.get('cache-control')).toBe('public, max-age=15');
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.text()).toBe('{"entries":[]}');
  });
});
