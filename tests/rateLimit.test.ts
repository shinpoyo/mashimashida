import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import worker, { type Env } from '../worker/src/index';
import { fakeD1, newDb } from './fakeD1';

const ADMIN_TOKEN = 'test-only';
const SITE = 'https://shinpoyo.com';
let db: Database;
let waiting: Promise<unknown>[];

async function send(path: string, o: { ip?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
  const req = new Request(`https://api.example${path}`, {
    method: o.body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': o.ip ?? '203.0.113.5', ...o.headers },
    body: o.body && JSON.stringify(o.body),
  });
  const ctx = { waitUntil: (p: Promise<unknown>) => waiting.push(p) } as unknown as ExecutionContext;
  const res = await worker.fetch(req, { DB: fakeD1(db), ALLOWED_ORIGINS: SITE, ADMIN_TOKEN, IP_SALT: 'x' } as unknown as Env, ctx);
  await Promise.all(waiting);
  return res;
}
const start = (ip?: string) => send('/v1/session', { ip, body: { mode: 'easy', penalty: 'none' } });
const play = (ip: string) => send('/v1/plays', { ip, body: { game: 'keshikasu' }, headers: { 'content-type': 'text/plain', origin: SITE } });
const admin = (token: string, ip: string) => send('/v1/admin/recent', { ip, headers: { authorization: `Bearer ${token}` } });
/** 同じ回線（/64）の中で、送るたびに変わる IPv6 の住所 */
const sameLine = (i: number) => `2001:db8:1:2:${i.toString(16)}::1`;

const times = <T>(n: number, f: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));
const count = (res: Response[], status: number) => res.filter((r) => r.status === status).length;
const written = () => db.query<{ c: number }, []>('SELECT total_changes() AS c').get()!.c;

beforeEach(() => {
  db = newDb();
  waiting = [];
  const saved = new Map<string, Response>();
  (globalThis as any).caches = {
    default: {
      match: async (r: Request) => saved.get(r.url)?.clone(),
      put: async (r: Request, res: Response) => void saved.set(r.url, res),
      delete: async (r: Request) => saved.delete(r.url),
    },
  };
});
afterEach(() => void setSystemTime());

describe('連投の制限', () => {
  test('同時に送っても、10分に60回まで', async () => {
    const res = await times(100, () => start());
    expect([count(res, 200), count(res, 429)]).toEqual([60, 40]);
  });

  test('IPv6 の住所を変えながら送っても、同じ回線なら60回まで。よその回線は止めない', async () => {
    const res = await times(100, (i) => start(sameLine(i)));
    expect([count(res, 200), count(res, 429)]).toEqual([60, 40]);
    expect((await start('2001:db8:1:3::1')).status).toBe(200);
  });

  test('断った送信では、データベースに何も書かない', async () => {
    await times(60, () => start());
    const before = written();
    expect(count(await times(20, () => start()), 429)).toBe(20);
    expect(written()).toBe(before);
  });

  test('10分たてば、また始められる', async () => {
    await times(61, () => start());
    expect((await start()).status).toBe(429);
    setSystemTime(Date.now() + 10 * 60 * 1000 + 1000);
    expect((await start()).status).toBe(200);
  });

  test('管理の合言葉は、20回まちがえたら止める。正しい合言葉は何回でも使える', async () => {
    expect(count(await times(20, (i) => admin(`wrong${i}`, '198.51.100.1')), 401)).toBe(20);
    expect((await admin(ADMIN_TOKEN, '198.51.100.1')).status).toBe(429);
    for (let i = 0; i < 30; i++) expect((await admin(ADMIN_TOKEN, '198.51.100.2')).status).toBe(200);
  });
});

describe('遊ばれた回数', () => {
  const plays = async (days: string) => ((await (await send(`/v1/plays?days=${days}`)).json()) as any).games;

  test('IPv6 の住所を変えて送っても、1つの回線から1日1回', async () => {
    await times(5, (i) => play(sameLine(i)));
    await play('203.0.113.9');
    expect(await plays('1')).toEqual([{ game: 'keshikasu', plays: 2 }]);
  });

  test('days を細かく変えても、控え（キャッシュ）をすり抜けられない', async () => {
    expect(await plays('7')).toEqual([]);
    await play('203.0.113.9');
    expect(await plays('7.01')).toEqual([]);
  });
});
