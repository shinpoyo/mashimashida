/**
 * マシマシ打 全国完飲番付 API
 *
 *   POST /v1/session            出題のシードを発行（1回使い切り）
 *   POST /v1/scores             打鍵の記録を受け取り、出題を再現して採点し直してから登録
 *   GET  /v1/rankings           番付（mode × period）
 *   GET  /v1/admin/recent       管理：最近の登録（要 ADMIN_TOKEN）
 *   POST /v1/admin/hide         管理：プレイヤーを番付から隠す／戻す（要 ADMIN_TOKEN）
 *   GET  /v1/admin/plays        管理：直近 90 日の、作品ごと・日ごとの遊ばれた回数と遊んだ人の数（要 ADMIN_TOKEN）
 *   GET  /admin/plays           管理：上の数を見る自分用のページ（ページに数は入っていない。合言葉はページで入れる）
 *   POST /v1/plays              shinpoyo.com：作品の「遊ぶ」を1回数える（1日・1作品・1人につき1回）
 *   GET  /v1/plays?days=30      shinpoyo.com：作品ごとの遊ばれた回数（直近 n 日）
 *
 * ゲームと同じ出題・判定・採点のコード（../../src/engine）をそのまま使う。
 */
import { MODES, makeCalls } from '../../src/engine/calls';
import { makeRng } from '../../src/engine/rng';
import { replayGame, ReplayError, type LotLog } from '../../src/engine/replay';
import { judgeRank } from '../../src/engine/scoring';
import { PENALTY_BY_ID } from '../../src/data/shop';
import { AVATAR_PRESETS, DEFAULT_PLAYER_NAME } from '../../src/data/playerPresets';
import type { GameMode, PenaltyId } from '../../src/types/game';
import { NAME_PROBLEM_TEXT, checkName, cleanName, safeName } from './ngwords';
import { adminPage } from './adminPage';

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS: string;
  /** 管理用 API の合言葉（wrangler secret） */
  ADMIN_TOKEN?: string;
  /** IP アドレスをハッシュにするときの塩（wrangler secret） */
  IP_SALT?: string;
  /** ローカル開発時のみ "true" を設定して localhost の CORS を許可する */
  ALLOW_LOCALHOST?: string;
  /** /v1/plays で許可する作品 ID のカンマ区切り一覧（未設定時は GAME_ID 形式チェックのみ） */
  ALLOWED_GAMES?: string;
}

const RANKED_MODES: GameMode[] = ['easy', 'normal', 'hard'];
const PERIODS = ['day', 'week', 'month', 'all'] as const;
type Period = (typeof PERIODS)[number];

const SESSION_TTL_MS = 30 * 60 * 1000;
const SESSION_CLEANUP_MS = 2 * 60 * 60 * 1000;
const SESSION_LIMIT = { count: 60, windowMs: 10 * 60 * 1000 };
const SCORE_LIMIT = { count: 30, windowMs: 10 * 60 * 1000 };
const ADMIN_LIMIT = { count: 20, windowMs: 10 * 60 * 1000 };
const MAX_BODY = 64 * 1024;
const TOP_N = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 作品の ID（shinpoyo.com の works/<id>/ と同じ） */
const GAME_ID = /^[a-z0-9-]{1,40}$/;
const PLAY_LIMIT = { count: 60, windowMs: 10 * 60 * 1000 };
/** 数えた記録を残す日数（これより古い日は毎日の掃除で消す） */
const PLAYS_KEEP_DAYS = 90;
/** GET /v1/plays で返す作品数の上限 */
const PLAYS_MAX_GAMES = 200;

let warnedDefaultSalt = false;

// ---------- 小道具 ----------

function allowedOrigin(req: Request, env: Env): boolean {
  const origin = req.headers.get('origin') || '';
  if (!origin) return false;
  const allowList = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  if (allowList.includes(origin)) return true;
  return env.ALLOW_LOCALHOST === 'true' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
}

function corsHeaders(req: Request, env: Env, pathname: string): Record<string, string> {
  // 管理用の API とページは、ほかのサイトの中からは読ませない
  if (pathname.startsWith('/v1/admin/') || pathname === '/admin' || pathname.startsWith('/admin/')) return { vary: 'origin' };
  const origin = req.headers.get('origin') || '';
  return allowedOrigin(req, env)
    ? {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '86400',
        vary: 'origin',
      }
    : { vary: 'origin' };
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...extra,
    },
  });
}

function fail(reason: string, message: string, status = 400): Response {
  return json({ ok: false, reason, message }, status);
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** バイト上限をストリーム単位で守りつつ JSON を読み込む */
async function readJson(req: Request, opts: { requireJsonContentType?: boolean } = {}): Promise<any> {
  if (opts.requireJsonContentType) {
    const ct = req.headers.get('content-type') || '';
    if (!/^application\/json(?:\s*;|$)/i.test(ct)) {
      throw new HttpError(415, 'unsupported_media_type', 'JSON 形式で送ってください');
    }
  }
  const lenHeader = req.headers.get('content-length');
  if (lenHeader !== null) {
    const len = Number(lenHeader);
    if (!Number.isFinite(len) || len < 0 || len > MAX_BODY) {
      throw new HttpError(413, 'too_large', '記録が大きすぎます');
    }
  }
  let text: string;
  if (req.body) {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let out = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_BODY) {
          await reader.cancel();
          throw new HttpError(413, 'too_large', '記録が大きすぎます');
        }
        out += decoder.decode(value, { stream: true });
      }
      out += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    text = out;
  } else {
    text = await req.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY) {
      throw new HttpError(413, 'too_large', '記録が大きすぎます');
    }
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'bad_json', '送られた内容を読めませんでした');
  }
}

class HttpError extends Error {
  constructor(public status: number, public reason: string, message: string) {
    super(message);
  }
}

/** 日本時間での日・週（月曜はじまり）・月の区切り */
export function periodKeys(ms: number): { day: string; week: string; month: string } {
  const jst = new Date(ms + 9 * 3600 * 1000);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const dow = (jst.getUTCDay() + 6) % 7; // 月曜=0
  const monday = new Date(jst.getTime() - dow * 86400 * 1000);
  return { day: ymd(jst), week: ymd(monday), month: ymd(jst).slice(0, 7) };
}

/** IPv6 アドレスを /64 プレフィックスに丸めて、同一ネットワークからの連投・重複カウント回避を防ぐ */
export function normalizeIp(raw: string): string {
  const ip = raw.trim().toLowerCase();
  if (!ip.includes(':')) return ip;
  // IPv4 射影 IPv6（::ffff:a.b.c.d）は IPv4 として扱う
  const v4Mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4Mapped) return v4Mapped[1];
  const parts = ip.split('::');
  if (parts.length > 2) return ip;
  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 ? left.length !== 8 : missing < 0) return ip;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return ip;
  return `${groups.slice(0, 4).map((g) => g.padStart(4, '0')).join(':')}/64`;
}

/**
 * 連投の制限。数えるのと比べるのを1つの SQL で済ませ、同時に送ってもすり抜けられないようにする。
 * 上限に達したら何も書かず、行を返さない（断るたびにデータベースの書き込み枠を使わないように）
 */
async function rateLimit(env: Env, key: string, limit: { count: number; windowMs: number }, now: number) {
  const row = await env.DB.prepare(
    `INSERT INTO rate (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate.reset_at <= ?3 THEN 1 ELSE rate.count + 1 END,
       reset_at = CASE WHEN rate.reset_at <= ?3 THEN ?2 ELSE rate.reset_at END
     WHERE rate.reset_at <= ?3 OR rate.count < ?4
     RETURNING count`,
  )
    .bind(key, now + limit.windowMs, now, limit.count)
    .first<{ count: number }>();
  if (!row) {
    throw new HttpError(429, 'rate_limited', '短い時間に何度も送られています。少し待ってから遊んでください');
  }
}

async function ipHash(req: Request, env: Env): Promise<string> {
  const ip = normalizeIp(req.headers.get('cf-connecting-ip') || 'unknown');
  const salt = env.IP_SALT;
  if (!salt && !warnedDefaultSalt) {
    warnedDefaultSalt = true;
    console.warn('IP_SALT secret is not configured; falling back to default salt');
  }
  return (await sha256(`${salt || 'mashimashi'}:${ip}`)).slice(0, 32);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** 12 桁 16 進数プレフィックスの範囲検索用上限（主キーインデックスを効かせるため） */
function nextHexPrefix(hex12: string): string {
  const next = (BigInt(`0x${hex12}`) + 1n).toString(16).padStart(12, '0');
  return next.length > 12 ? 'g' : next;
}

// ---------- 人間らしさの検査 ----------

/** 打鍵の記録が人の操作として不自然でないか。問題があれば理由を返す */
export function implausible(lots: LotLog[], keys: number, typingMs: number, wallMs: number): string | null {
  // 2ロット以上進んだ場合はロット間の演出待機（900ms〜）も最低限含まれる。通信遅延を考慮して 1.5 秒の余裕を持たせる
  const minInterLotMs = Math.max(0, lots.length - 1) * 700;
  if (wallMs + 1500 < typingMs + minInterLotMs) return 'wall';
  const kps = typingMs > 0 ? keys / (typingMs / 1000) : 0;
  if (keys >= 5 && (typingMs <= 0 || kps > 25)) return 'speed';
  if (keys >= 20 && kps > 16) return 'speed';
  // 30ms 未満の間隔が多すぎる・各ロットの最初の1打が早すぎる
  let gaps = 0;
  let quick = 0;
  let firsts = 0;
  let instantFirsts = 0;
  for (const lot of lots) {
    if (lot.t.length) {
      firsts++;
      if (lot.t[0] < 120) instantFirsts++;
    }
    for (let i = 1; i < lot.t.length; i++) {
      gaps++;
      if (lot.t[i] - lot.t[i - 1] < 30) quick++;
    }
  }
  if (gaps >= 20 && quick / gaps > 0.3) return 'interval';
  if (firsts >= 4 && instantFirsts / firsts > 0.5) return 'reaction';
  return null;
}

// ---------- API ----------

async function createSession(req: Request, env: Env): Promise<Response> {
  const body = await readJson(req, { requireJsonContentType: true });
  const mode = body?.mode as GameMode;
  const penalty = body?.penalty as PenaltyId;
  if (!RANKED_MODES.includes(mode) || typeof penalty !== 'string' || !Object.hasOwn(PENALTY_BY_ID, penalty)) {
    throw new HttpError(400, 'bad_mode', '食券かペナルティの指定が正しくありません');
  }
  const now = Date.now();
  const ip = await ipHash(req, env);
  await rateLimit(env, `s:${ip}`, SESSION_LIMIT, now);
  const id = crypto.randomUUID();
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  await env.DB.prepare('INSERT INTO sessions (id, seed, mode, penalty, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, seed, mode, penalty, ip, now)
    .run();
  return json({ id, seed });
}

async function submitScore(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const body = await readJson(req, { requireJsonContentType: true });
  const now = Date.now();
  const ip = await ipHash(req, env);
  await rateLimit(env, `p:${ip}`, SCORE_LIMIT, now);

  const sessionId = String(body?.sessionId || '');
  const playerId = String(body?.playerId || '');
  if (!UUID_RE.test(playerId)) return fail('bad_player', 'プレイヤー ID が正しくありません');
  const lots = body?.lots as LotLog[];
  if (!Array.isArray(lots) || lots.length > 20) return fail('invalid', '記録の形式が正しくありません');

  const name = cleanName(body?.name, DEFAULT_PLAYER_NAME);
  const problem = checkName(name);
  if (problem) return fail('name', `${NAME_PROBLEM_TEXT[problem]}。常連カードで名前を変えてください`);
  const avatar = AVATAR_PRESETS.some((a) => a.id === body?.avatar) ? String(body.avatar) : 'ramen';

  const session = await env.DB.prepare('SELECT seed, mode, penalty, created_at, used FROM sessions WHERE id = ?')
    .bind(sessionId)
    .first<{ seed: number; mode: GameMode; penalty: PenaltyId; created_at: number; used: number }>();
  if (!session) return fail('session', '対局の記録が見つかりません');
  if (session.used) return fail('used', 'この対局はすでに登録されています');
  if (now - session.created_at > SESSION_TTL_MS) return fail('expired', '対局から時間がたちすぎています');
  // 先に使用済みにする（同じ記録の二重登録を防ぐ）
  const mark = await env.DB.prepare('UPDATE sessions SET used = 1 WHERE id = ? AND used = 0').bind(sessionId).run();
  if (!mark.meta.changes) return fail('used', 'この対局はすでに登録されています');

  const cfg = MODES[session.mode];
  const rule = PENALTY_BY_ID[session.penalty];
  const calls = makeCalls(cfg, makeRng(session.seed));
  let r;
  try {
    r = replayGame(cfg, rule, calls, lots);
  } catch (e) {
    if (e instanceof ReplayError) return fail('invalid', '記録を確かめられませんでした');
    throw e;
  }
  if (!r.complete && !r.expelled) return fail('invalid', '記録を確かめられませんでした');
  const odd = implausible(lots, r.keys, r.typingMs, now - session.created_at);
  if (odd) return fail('suspicious', '人の操作として不自然な記録のため登録しませんでした');

  const judged = judgeRank(cfg, { keys: r.keys, miss: r.miss, breaks: r.breaks, typingMs: r.typingMs });
  const rank = r.expelled ? '強制退店' : judged.rank;
  const playerHash = await sha256(playerId);
  const keys = periodKeys(now);

  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO players (player_hash, name, avatar, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(player_hash) DO UPDATE SET name = ?2, avatar = ?3, updated_at = ?4',
    ).bind(playerHash, name, avatar, now),
    env.DB.prepare(
      'INSERT INTO scores (player_hash, mode, penalty, score, rank, kps, accuracy, created_at, day, week, month) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(playerHash, session.mode, session.penalty, r.score, rank, Math.round(judged.kps * 100) / 100, Math.round(judged.acc * 1000) / 10, now, keys.day, keys.week, keys.month),
  ]);

  // 登録した人がすぐ自分の順位を見られるよう、この食券の番付のキャッシュを消す
  ctx.waitUntil(Promise.all(PERIODS.map((p) => caches.default.delete(rankingCacheKey(session.mode, p, keys)))));

  const positions = await positionsOf(env, session.mode, keys, playerHash);
  return json({ ok: true, score: r.score, rank, positions });
}

function periodFilter(period: Period, keys: { day: string; week: string; month: string }): { sql: string; args: string[] } {
  switch (period) {
    case 'day':
      return { sql: ' AND s.day = ?', args: [keys.day] };
    case 'week':
      return { sql: ' AND s.week = ?', args: [keys.week] };
    case 'month':
      return { sql: ' AND s.month = ?', args: [keys.month] };
    case 'all':
      return { sql: '', args: [] };
  }
}

/** 4期間ぶんの順位を 2 回の batch クエリでまとめて求める */
async function positionsOf(
  env: Env,
  mode: GameMode,
  keys: ReturnType<typeof periodKeys>,
  playerHash: string,
): Promise<Record<Period, number | null>> {
  const mineStmts = PERIODS.map((p) => {
    const f = periodFilter(p, keys);
    return env.DB.prepare(`SELECT MAX(s.score) AS best FROM scores s WHERE s.mode = ? AND s.player_hash = ?${f.sql}`).bind(mode, playerHash, ...f.args);
  });
  const mineRes = await env.DB.batch<{ best: number | null }>(mineStmts);

  const positions: Record<Period, number | null> = { day: null, week: null, month: null, all: null };
  const activePeriods: Period[] = [];
  const aboveStmts: D1PreparedStatement[] = [];

  PERIODS.forEach((p, idx) => {
    const best = mineRes[idx]?.results?.[0]?.best;
    if (best == null) return;
    const f = periodFilter(p, keys);
    activePeriods.push(p);
    aboveStmts.push(
      env.DB.prepare(
        `SELECT COUNT(DISTINCT s.player_hash) AS c
         FROM scores s
         JOIN players p ON p.player_hash = s.player_hash
         WHERE s.mode = ? AND p.hidden = 0${f.sql} AND s.score > ?`,
      ).bind(mode, ...f.args, best),
    );
  });

  if (aboveStmts.length) {
    const aboveRes = await env.DB.batch<{ c: number }>(aboveStmts);
    activePeriods.forEach((p, idx) => {
      positions[p] = (aboveRes[idx]?.results?.[0]?.c ?? 0) + 1;
    });
  }
  return positions;
}

function rankingCacheKey(mode: GameMode, period: Period, keys: ReturnType<typeof periodKeys>): Request {
  const bucket = period === 'all' ? 'all' : keys[period];
  return new Request(`https://cache.internal/rankings?mode=${mode}&period=${period}&k=${bucket}`);
}

async function rankings(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const mode = url.searchParams.get('mode') as GameMode;
  const period = url.searchParams.get('period') as Period;
  if (!RANKED_MODES.includes(mode) || !PERIODS.includes(period)) throw new HttpError(400, 'bad_query', '指定が正しくありません');

  const keys = periodKeys(Date.now());
  const cache = caches.default;
  const cacheKey = rankingCacheKey(mode, period, keys);
  const hit = await cache.match(cacheKey);
  // 取り出した応答は Cloudflare が max-age を4時間に延ばしているので、15秒に戻す（隠した名前がブラウザに残らないように）
  if (hit) return new Response(hit.body, { headers: { ...Object.fromEntries(hit.headers), 'cache-control': 'public, max-age=15' } });

  const f = periodFilter(period, keys);
  const { results } = await env.DB.prepare(
    `SELECT x.player_hash, p.name, p.avatar, x.score, x.penalty, x.rank, x.kps, x.accuracy, x.created_at FROM (
       SELECT s.*, ROW_NUMBER() OVER (PARTITION BY s.player_hash ORDER BY s.score DESC, s.created_at ASC, s.id ASC) AS rn
       FROM scores s WHERE s.mode = ?${f.sql}
     ) x JOIN players p ON p.player_hash = x.player_hash
     WHERE x.rn = 1 AND p.hidden = 0
     ORDER BY x.score DESC, x.created_at ASC, x.player_hash ASC LIMIT ${TOP_N}`,
  )
    .bind(mode, ...f.args)
    .all<{ player_hash: string; name: string; avatar: string; score: number; penalty: string; rank: string; kps: number; accuracy: number; created_at: number }>();

  let lastScore = -1;
  let lastPos = 0;
  const entries = results.map((row, i) => {
    const position = row.score === lastScore ? lastPos : i + 1;
    lastScore = row.score;
    lastPos = position;
    return {
      position,
      name: safeName(row.name), // チェックを強くする前に登録された名前もある
      avatar: row.avatar,
      score: row.score,
      penalty: row.penalty,
      rank: row.rank,
      kps: row.kps,
      accuracy: row.accuracy,
      at: row.created_at,
      ph: row.player_hash.slice(0, 12),
    };
  });
  const res = json({ mode, period, entries }, 200, { 'cache-control': 'public, max-age=15' });
  ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

// ---------- shinpoyo.com の作品カウンター ----------

/** navigator.sendBeacon から送られる（content-type は text/plain）。中身は {"game":"keshikasu"} */
async function countPlay(req: Request, env: Env): Promise<Response> {
  // ほかのサイトから数を水増しされないよう、shinpoyo.com からの送信だけを受け付ける
  if (!allowedOrigin(req, env)) throw new HttpError(403, 'origin', '送信元が正しくありません');
  const body = await readJson(req);
  const game = String(body?.game || '');
  if (!GAME_ID.test(game)) throw new HttpError(400, 'bad_game', '作品の指定が正しくありません');
  if (env.ALLOWED_GAMES) {
    const allowedGames = env.ALLOWED_GAMES.split(',').map((s) => s.trim()).filter(Boolean);
    if (allowedGames.length && !allowedGames.includes(game)) {
      throw new HttpError(400, 'bad_game', '作品の指定が正しくありません');
    }
  }
  const now = Date.now();
  const ip = await ipHash(req, env);
  await rateLimit(env, `g:${ip}`, PLAY_LIMIT, now);
  await env.DB.prepare('INSERT OR IGNORE INTO plays (game, day, ip_hash) VALUES (?, ?, ?)').bind(game, periodKeys(now).day, ip).run();
  return json({ ok: true });
}

/** 直近 days 日（日本時間、今日を含む）の作品ごとの回数 */
async function playCounts(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const rawDays = Number(new URL(req.url).searchParams.get('days'));
  const days = Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(PLAYS_KEEP_DAYS, Math.trunc(rawDays)) : 30;
  const now = Date.now();
  const today = periodKeys(now).day;
  const cacheKey = new Request(`https://cache.internal/plays?days=${days}&day=${today}`);
  const hit = await caches.default.match(cacheKey);
  if (hit) return new Response(hit.body, hit);
  const from = periodKeys(now - (days - 1) * 86400 * 1000).day;
  const { results } = await env.DB.prepare(
    `SELECT game, COUNT(*) AS plays FROM plays WHERE day >= ? GROUP BY game ORDER BY plays DESC, game ASC LIMIT ${PLAYS_MAX_GAMES}`,
  )
    .bind(from)
    .all<{ game: string; plays: number }>();
  const res = json({ days, from, to: today, games: results }, 200, { 'cache-control': 'public, max-age=600' });
  ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
  return res;
}

async function requireAdmin(req: Request, env: Env) {
  const key = `a:${await ipHash(req, env)}`;
  await rateLimit(env, key, ADMIN_LIMIT, Date.now());
  const auth = req.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1] : '';
  if (!env.ADMIN_TOKEN || !token) throw new HttpError(401, 'unauthorized', '管理用の合言葉が違います');
  const [givenHash, expectedHash] = await Promise.all([sha256(token), sha256(env.ADMIN_TOKEN)]);
  if (!timingSafeEqual(givenHash, expectedHash)) throw new HttpError(401, 'unauthorized', '管理用の合言葉が違います');
  // 正しい合言葉なら数え直す（荒らしの名前をまとめて隠すときに、途中で止まらないように）
  await env.DB.prepare('DELETE FROM rate WHERE key = ?').bind(key).run();
}

async function adminRecent(req: Request, env: Env): Promise<Response> {
  await requireAdmin(req, env);
  const url = new URL(req.url);
  const before = Number(url.searchParams.get('before'));
  const mode = url.searchParams.get('mode') as GameMode | null;
  const conds: string[] = [];
  const args: (string | number)[] = [];
  if (Number.isInteger(before) && before > 0) {
    conds.push('s.id < ?');
    args.push(before);
  }
  if (mode && RANKED_MODES.includes(mode)) {
    conds.push('s.mode = ?');
    args.push(mode);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')} ` : '';
  const { results } = await env.DB.prepare(
    `SELECT s.id, substr(s.player_hash, 1, 12) AS ph, p.name, p.hidden, s.mode, s.penalty, s.score, s.kps, s.accuracy, s.created_at
     FROM scores s JOIN players p ON p.player_hash = s.player_hash ${where}ORDER BY s.id DESC LIMIT 100`,
  )
    .bind(...args)
    .all();
  return json({ results });
}

async function adminHide(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  await requireAdmin(req, env);
  const body = await readJson(req, { requireJsonContentType: true });
  const ph = String(body?.ph || '');
  if (!/^[0-9a-f]{12}$/.test(ph)) throw new HttpError(400, 'bad_ph', 'ph は12文字の英数字で指定してください');
  const hidden = body?.hidden === false ? 0 : 1;
  const r = await env.DB.prepare('UPDATE players SET hidden = ? WHERE player_hash >= ? AND player_hash < ?')
    .bind(hidden, ph, nextHexPrefix(ph))
    .run();
  // 非表示／復帰がすぐ番付へ反映されるようキャッシュを消す
  const keys = periodKeys(Date.now());
  ctx.waitUntil(
    Promise.all(RANKED_MODES.flatMap((m) => PERIODS.map((p) => caches.default.delete(rankingCacheKey(m, p, keys))))),
  );
  return json({ ok: true, changed: r.meta.changes });
}

// ---------- 自分用：遊ばれた回数を見る（ページは adminPage.ts） ----------

/**
 * 直近 90 日（日本時間、今日を含む）の、作品ごと・日ごとの回数と、日ごとの遊んだ人の数。
 * 人の数は IP のハッシュで数えるので、同じ回線の人はまとめて 1 人になる（目安）。
 * unique は、直近 7 日・30 日・90 日のそれぞれで、重なりなしに数えた人の数
 */
async function adminPlays(req: Request, env: Env): Promise<Response> {
  await requireAdmin(req, env);
  const now = Date.now();
  const dates = Array.from({ length: PLAYS_KEEP_DAYS }, (_, i) => periodKeys(now - (PLAYS_KEEP_DAYS - 1 - i) * 86400 * 1000).day);
  const index = new Map(dates.map((d, i) => [d, i]));
  const since = (days: number) => dates[dates.length - days];
  const [perGame, perDay, unique] = await Promise.all([
    env.DB.prepare('SELECT game, day, COUNT(*) AS n FROM plays WHERE day >= ? GROUP BY game, day')
      .bind(dates[0])
      .all<{ game: string; day: string; n: number }>(),
    env.DB.prepare('SELECT day, COUNT(DISTINCT ip_hash) AS n FROM plays WHERE day >= ? GROUP BY day')
      .bind(dates[0])
      .all<{ day: string; n: number }>(),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN day >= ?1 THEN ip_hash END) AS d7,
              COUNT(DISTINCT CASE WHEN day >= ?2 THEN ip_hash END) AS d30,
              COUNT(DISTINCT ip_hash) AS dall
       FROM plays WHERE day >= ?3`,
    )
      .bind(since(7), since(30), dates[0])
      .first<{ d7: number; d30: number; dall: number }>(),
  ]);
  const games = new Map<string, number[]>();
  for (const r of perGame.results) {
    const i = index.get(r.day);
    if (i === undefined) continue;
    const daily = games.get(r.game) ?? new Array<number>(dates.length).fill(0);
    daily[i] = Number(r.n);
    games.set(r.game, daily);
  }
  const people = new Array<number>(dates.length).fill(0);
  for (const r of perDay.results) {
    const i = index.get(r.day);
    if (i !== undefined) people[i] = Number(r.n);
  }
  const list = [...games]
    .map(([game, daily]) => ({ game, total: daily.reduce((a, b) => a + b, 0), daily }))
    .sort((a, b) => b.total - a.total || (a.game < b.game ? -1 : a.game > b.game ? 1 : 0))
    .slice(0, PLAYS_MAX_GAMES);
  return json({
    ok: true,
    dates,
    people,
    unique: { 7: Number(unique?.d7 ?? 0), 30: Number(unique?.d30 ?? 0), [PLAYS_KEEP_DAYS]: Number(unique?.dall ?? 0) },
    games: list,
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(req.url);
    const cors = corsHeaders(req, env, pathname);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res: Response;
    try {
      if (req.method === 'POST' && pathname === '/v1/session') res = await createSession(req, env);
      else if (req.method === 'POST' && pathname === '/v1/scores') res = await submitScore(req, env, ctx);
      else if (req.method === 'GET' && pathname === '/v1/rankings') res = await rankings(req, env, ctx);
      else if (req.method === 'GET' && pathname === '/v1/admin/recent') res = await adminRecent(req, env);
      else if (req.method === 'POST' && pathname === '/v1/admin/hide') res = await adminHide(req, env, ctx);
      else if (req.method === 'GET' && pathname === '/v1/admin/plays') res = await adminPlays(req, env);
      else if (req.method === 'GET' && (pathname === '/admin' || pathname.startsWith('/admin/')))
        res = adminPage(new URL(req.url)) ?? fail('not_found', 'ページがありません', 404);
      else if (req.method === 'POST' && pathname === '/v1/plays') res = await countPlay(req, env);
      else if (req.method === 'GET' && pathname === '/v1/plays') res = await playCounts(req, env, ctx);
      else if (req.method === 'GET' && pathname === '/') res = json({ name: 'mashimashi-ranking', ok: true });
      else res = fail('not_found', 'ページがありません', 404);
    } catch (e) {
      if (e instanceof HttpError) res = fail(e.reason, e.message, e.status);
      else {
        console.error(e);
        res = fail('server', 'サーバーでエラーが起きました', 500);
      }
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },

  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE created_at < ?').bind(now - SESSION_CLEANUP_MS),
      env.DB.prepare('DELETE FROM rate WHERE reset_at < ?').bind(now),
      env.DB.prepare('DELETE FROM plays WHERE day < ?').bind(periodKeys(now - PLAYS_KEEP_DAYS * 86400 * 1000).day),
    ]);
  },
};
