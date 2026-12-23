import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import worker, { periodKeys, type Env } from '../worker/src/index';
import { fakeD1, newDb } from './fakeD1';

// 自分用の「遊ばれた回数」（GET /v1/admin/plays と /admin/plays のページ）

const ADMIN_TOKEN = 'test-only-token';
const SITE = 'https://shinpoyo.com';
let db: Database;

async function send(path: string, o: { method?: string; ip?: string; headers?: Record<string, string> } = {}): Promise<Response> {
  const req = new Request(`https://api.example${path}`, {
    method: o.method ?? 'GET',
    headers: { 'cf-connecting-ip': o.ip ?? '203.0.113.9', ...o.headers },
  });
  const ctx = { waitUntil() {} } as unknown as ExecutionContext;
  return worker.fetch(req, { DB: fakeD1(db), ALLOWED_ORIGINS: SITE, ADMIN_TOKEN, IP_SALT: 'x' } as unknown as Env, ctx);
}
const bearer = (token = ADMIN_TOKEN) => ({ authorization: `Bearer ${token}` });
/** 今日から ago 日前（日本時間）の日付 */
const day = (ago: number) => periodKeys(Date.now() - ago * 86400 * 1000).day;
/** その日にその作品を、その人（IP のハッシュのかわり）が遊んだ記録 */
const played = (game: string, ago: number, who: string) =>
  db.query('INSERT INTO plays (game, day, ip_hash) VALUES (?, ?, ?)').run(game, day(ago), who);

type Stats = {
  ok: boolean;
  dates: string[];
  people: number[];
  unique: Record<string, number>;
  games: { game: string; total: number; daily: number[] }[];
};

beforeEach(() => {
  db = newDb();
  setSystemTime(new Date('2026-12-23T03:00:00Z')); // 日本時間 12/23 の昼
  const saved = new Map<string, Response>();
  (globalThis as any).caches = {
    default: {
      match: async (r: Request) => saved.get(r.url)?.clone(),
      put: async (r: Request, res: Response) => void saved.set(r.url, res),
      delete: async (r: Request) => saved.delete(r.url),
    },
  };
});
afterEach(() => setSystemTime());

describe('GET /v1/admin/plays', () => {
  test('合言葉がない・違うときは見られない', async () => {
    const none = await send('/v1/admin/plays');
    expect(none.status).toBe(401);
    const wrong = await send('/v1/admin/plays', { headers: bearer('wrong') });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { reason: string }).reason).toBe('unauthorized');
    // 合言葉を URL に入れても通らない
    expect((await send(`/v1/admin/plays?token=${ADMIN_TOKEN}`)).status).toBe(401);
  });

  test('作品ごと・日ごとの回数と、日ごとの遊んだ人の数を返す', async () => {
    played('keshikasu', 0, 'a');
    played('keshikasu', 0, 'b');
    played('mashimashida', 0, 'a'); // a は今日 2 作品で遊んだ（人の数は 1 人）
    played('keshikasu', 1, 'a');
    played('keshikasu', 10, 'c');
    played('mashimashida', 40, 'd');
    played('keshikasu', 120, 'e'); // 90 日より前は入れない

    const res = await send('/v1/admin/plays', { headers: bearer() });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const s = (await res.json()) as Stats;
    expect(s.ok).toBe(true);
    expect(s.dates.length).toBe(90);
    expect(s.dates.at(-1)).toBe('2026-12-23');
    expect(s.dates[0]).toBe(day(89));

    expect(s.games.map((g) => [g.game, g.total])).toEqual([
      ['keshikasu', 4],
      ['mashimashida', 2],
    ]);
    const kesh = s.games[0].daily;
    expect(kesh.length).toBe(90);
    expect([kesh[89], kesh[88], kesh[79]]).toEqual([2, 1, 1]);
    expect(s.games[1].daily[89 - 40]).toBe(1);

    expect([s.people[89], s.people[88], s.people[79], s.people[49]]).toEqual([2, 1, 1, 1]);
    expect(s.unique).toEqual({ 7: 2, 30: 3, 90: 4 });
  });

  test('記録がなくても、90 日分の 0 を返す', async () => {
    const s = (await (await send('/v1/admin/plays', { headers: bearer() })).json()) as Stats;
    expect(s.games).toEqual([]);
    expect(s.people.length).toBe(90);
    expect(s.people.every((n) => n === 0)).toBe(true);
    expect(s.unique).toEqual({ 7: 0, 30: 0, 90: 0 });
  });

  test('日の区切りは日本時間', async () => {
    setSystemTime(new Date('2026-12-22T15:30:00Z')); // 日本時間 12/23 の 0:30
    played('keshikasu', 0, 'a');
    const s = (await (await send('/v1/admin/plays', { headers: bearer() })).json()) as Stats;
    expect(s.dates.at(-1)).toBe('2026-12-23');
    expect(s.games[0].daily[89]).toBe(1);
  });

  test('ほかのサイトの中からは読めない（CORS を返さない）', async () => {
    const res = await send('/v1/admin/plays', { headers: { ...bearer(), origin: SITE } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await send('/v1/admin/plays', { method: 'OPTIONS', headers: { origin: SITE } });
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('サイトの並べ替えが使う GET /v1/plays は、これまでどおりだれでも読める', async () => {
    played('keshikasu', 0, 'a');
    const res = await send('/v1/plays?days=30');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ days: 30, from: day(29), to: '2026-12-23', games: [{ game: 'keshikasu', plays: 1 }] });
  });
});

describe('自分用のページ /admin/plays', () => {
  test('合言葉なしで開けるが、ページに数は入っていない', async () => {
    played('keshikasu', 0, 'a');
    const res = await send('/admin/plays');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<script src="/admin/plays.js" defer></script>');
    expect(html).toContain('type="password"');
    expect(html).not.toContain('keshikasu');
    // 日本語がそのまま出る（\u904A のような書き方のまま出ない）
    expect(html).toContain('<h1>遊ばれた回数</h1>');
    expect(html).not.toMatch(/\\u[0-9a-f]{4}/i);
  });

  test('検索に出さない・ほかのサイトに埋め込ませない・外のスクリプトを読まない', async () => {
    const res = await send('/admin/plays');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    // Cloudflare に計測のスクリプトを差し込ませない
    expect(res.headers.get('cache-control')).toContain('no-transform');
  });

  test('CSS と JS も出す。JS は数を合言葉つきで読みにいく', async () => {
    const css = await send('/admin/plays.css');
    expect(css.status).toBe(200);
    expect(css.headers.get('content-type')).toContain('text/css');
    const js = await send('/admin/plays.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('text/javascript');
    const code = await js.text();
    expect(code).toContain("fetch('/v1/admin/plays'");
    expect(code).toContain("'Bearer ' + st.token");
    expect(code).toContain('合言葉が違います');
    expect(code).not.toMatch(/\\u[0-9a-f]{4}/i);
    expect(() => new Function(code)).not.toThrow(); // 書きまちがいで動かない JS を出さない
  });

  test('打ちまちがえやすい住所はページへ案内し、ほかは「ない」', async () => {
    for (const p of ['/admin', '/admin/', '/admin/plays/']) {
      const res = await send(p);
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe('/admin/plays');
    }
    expect((await send('/admin/other')).status).toBe(404);
    expect((await send('/admin/plays', { method: 'POST' })).status).toBe(404);
  });

  test('暗号化なしの http では開かせず、https へ案内する', async () => {
    const env = { DB: fakeD1(db), ALLOWED_ORIGINS: SITE, ADMIN_TOKEN, IP_SALT: 'x' } as unknown as Env;
    const ctx = { waitUntil() {} } as unknown as ExecutionContext;
    for (const [p, to] of [['/admin/plays', '/admin/plays'], ['/admin/plays.js', '/admin/plays.js'], ['/admin', '/admin/plays']]) {
      const res = await worker.fetch(new Request(`http://api.example${p}`), env, ctx);
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe(`https://api.example${to}`);
    }
    expect((await send('/admin/plays')).headers.get('strict-transport-security')).toBe('max-age=31536000');
    // 手元の開発（wrangler dev）は http のまま開ける
    expect((await worker.fetch(new Request('http://localhost:8787/admin/plays'), env, ctx)).status).toBe(200);
  });
});
