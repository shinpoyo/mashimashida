import React, { useState, useEffect, useRef, useCallback, useReducer } from 'react';
import confetti from 'canvas-confetti';
import { GameResult, GameSettings } from '../types/game';
import { TICKET_CONFIGS, PENALTY_BY_ID } from '../data/shop';
import { MODES, makeCalls, pick, QUESTIONS, DEFAULT_LV, type Call } from '../engine/calls';
import { Typer, MultiTyper, type CallTyper } from '../engine/romaji';
import { lotScoreMs, judgeRank } from '../engine/scoring';
import { makeRng, randomSeed } from '../engine/rng';
import { replayGame, lotLimitMs, type LotLog } from '../engine/replay';
import { RANKING_ENABLED, rankingOptIn, rankingAvatar, requestSession, submitScore, PERIODS, type Period } from '../utils/ranking';
import type { PlayerAvatar } from '../data/player';
import { soundManager } from '../utils/audio';
import { BowlView, ChefPhoto, RamenPhoto, type ChefMood } from './JiroArt';
import { RuleIntro } from './RuleIntro';

interface TypingBattleProps {
  settings: GameSettings;
  /** 結果を記録し、自己ベスト更新なら true を返す */
  onRecord: (result: GameResult) => boolean;
  /** 全国番付への登録が完了したときに呼ばれる */
  onRankingUpdated?: () => void;
  onShowBoard: () => void;
  onQuit: () => void;
  /** 全国番付に載せる名前とアイコン（常連カードの設定） */
  player: { name: string; avatar: PlayerAvatar };
}

/** 全国番付への登録状況（結果画面に表示） */
type RankState =
  | { status: 'off' | 'optout' | 'unranked' | 'gaveup' | 'sending' }
  | { status: 'done'; positions: Record<Period, number | null> }
  | { status: 'error'; message: string };

type Phase = 'intro' | 'countdown' | 'play' | 'serve' | 'over';

interface GameState {
  calls: Call[];
  idx: number;
  typer: CallTyper | null;
  limit: number;
  lotStart: number;
  keys: number;
  miss: number;
  breaks: number;
  typingMs: number;
  fastest: number;
  chain: number;
  maxChain: number;
  score: number;
  served: number;
  startedAt: number;
  /** ロットの持ち時間（ミリ秒） */
  limitMs: number;
  /** 打鍵の記録（結果の確定と全国番付の検証に使う） */
  log: LotLog[];
  /** 全国番付のセッション（サーバーからもらった出題のシード）。なければ番付に載らない */
  session: { id: string; seed: number } | null;
}

const VERDICTS = ['CRITICAL GANKO HIT!!', 'MASHIMASHI PERFECT!!', 'SPEED CALL MASTER!!', 'ロット完全維持!!'];

/** スペース込みのカナ文字列を、スペース抜きの進捗文字数（done）で入力済み／未入力に分ける */
function splitKanaByDone(spacedKana: string, done: number): [string, string] {
  let seen = 0;
  let cut = 0;
  for (let i = 0; i < spacedKana.length; i++) {
    if (seen >= done) break;
    if (!/\s/.test(spacedKana[i])) seen++;
    cut = i + 1;
  }
  return [spacedKana.slice(0, cut), spacedKana.slice(cut)];
}

export const TypingBattle: React.FC<TypingBattleProps> = ({ settings, onRecord, onRankingUpdated, onShowBoard, onQuit, player }) => {
  const cfg = MODES[settings.mode];
  const ticket = TICKET_CONFIGS[settings.mode];
  const rule = PENALTY_BY_ID[settings.penalty];
  const scoreMult = rule.scoreRate;

  const newState = (seed: number = randomSeed()): GameState => ({
    calls: makeCalls(cfg, makeRng(seed)),
    idx: 0,
    typer: null,
    limit: 0,
    lotStart: 0,
    keys: 0,
    miss: 0,
    breaks: 0,
    typingMs: 0,
    fastest: Infinity,
    chain: 0,
    maxChain: 0,
    score: 0,
    served: 0,
    startedAt: performance.now(),
    limitMs: 0,
    log: [],
    session: null,
  });

  const g = useRef<GameState>(newState());
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [phase, setPhase] = useState<Phase>('intro');
  const [countdown, setCountdown] = useState<number>(3);
  const [paused, setPaused] = useState<boolean>(false);
  const [mood, setMood] = useState<ChefMood>('wait');
  const [bubble, setBubble] = useState<string>('食券を拝見します');
  const [bubbleKey, setBubbleKey] = useState<number>(0);
  /** 提供カウンターの丼の状態 */
  const [counter, setCounter] = useState<'cooking' | 'served' | 'ng'>('cooking');
  const [serveKey, setServeKey] = useState<number>(0);
  const [cardState, setCardState] = useState<'' | 'ok' | 'ng'>('');
  const [revealed, setRevealed] = useState<string>('');
  const [verdict, setVerdict] = useState<string>('—');
  const [shake, setShake] = useState<boolean>(false);
  const [imeWarn, setImeWarn] = useState<boolean>(false);
  const [result, setResult] = useState<GameResult | null>(null);
  const [rankState, setRankState] = useState<RankState>({ status: 'off' });
  /** start() のたびに増える番号。古い通信の結果を無視するため */
  const runId = useRef<number>(0);

  const phaseRef = useRef<Phase>('intro');
  const pausedRef = useRef<boolean>(false);
  const pausedAt = useRef<number>(0);
  const overAt = useRef<number>(0);
  const nextTickAt = useRef<number>(0);
  const timers = useRef<number[]>([]);
  const rafId = useRef<number>(0);
  const timerBar = useRef<HTMLDivElement>(null);
  const timeLeftEl = useRef<HTMLSpanElement>(null);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    cancelAnimationFrame(rafId.current);
  };
  const setPhaseBoth = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };
  const say = (text: string, m: ChefMood) => {
    setBubble(text);
    setMood(m);
    setBubbleKey((k) => k + 1);
  };

  // ---------- 進行 ----------
  const finish = useCallback(
    (opts: { expelled?: 'breaks' | 'misses'; gaveUp?: boolean } = {}) => {
      clearTimers();
      // 進行中のセッション待ちや古い送信コールバックを無効化する
      const run = ++runId.current;
      const s = g.current;
      // 打鍵の記録から採点をやり直して確定する（サーバーの検証と同じ計算）
      if (!cfg.super) {
        try {
          const r = replayGame(cfg, rule, s.calls, s.log, { gaveUp: !!opts.gaveUp });
          Object.assign(s, { score: r.score, keys: r.keys, miss: r.miss, breaks: r.breaks, typingMs: r.typingMs, served: r.served, maxChain: r.maxChain });
          s.fastest = r.fastestMs ?? Infinity;
        } catch (e) {
          console.error('replayGame failed on client finish:', e);
        }
      }
      const { acc, kps, rank, comment } = judgeRank(cfg, { keys: s.keys, miss: s.miss, breaks: s.breaks, typingMs: s.typingMs });
      const res: GameResult = {
        mode: settings.mode,
        penalty: settings.penalty,
        score: s.score,
        kps,
        wpm: Math.round((kps * 60) / 5),
        accuracy: Math.round(acc * 1000) / 10,
        keys: s.keys,
        misses: s.miss,
        breaks: s.breaks,
        fastestMs: isFinite(s.fastest) ? Math.round(s.fastest) : null,
        maxChain: s.maxChain,
        lotsServed: s.served,
        lots: cfg.lots,
        rank: opts.expelled || opts.gaveUp ? '強制退店' : rank,
        rankComment: opts.expelled === 'misses'
          ? '「打ち間違いだらけの客に喰わせる麺はねえ！」'
          : opts.expelled
          ? '「ロットを乱した客に喰わせる麺はねえ！」'
          : opts.gaveUp
            ? '箸を置いて店を出た…'
            : comment,
        expelled: !!opts.expelled,
        gaveUp: !!opts.gaveUp,
        isBest: false,
        durationSec: Math.max(0, Math.round((performance.now() - s.startedAt) / 100) / 10),
      };
      res.isBest = onRecord(res);
      setResult(res);
      // 全国番付へ登録（ギブアップは載せない）
      if (!RANKING_ENABLED || cfg.super) setRankState({ status: 'off' });
      else if (!rankingOptIn()) setRankState({ status: 'optout' });
      else if (opts.gaveUp) setRankState({ status: 'gaveup' });
      else if (!s.session) setRankState({ status: 'unranked' });
      else {
        setRankState({ status: 'sending' });
        submitScore({ sessionId: s.session.id, name: player.name, avatar: rankingAvatar(player.avatar), lots: s.log }).then((r) => {
          if (run !== runId.current) return;
          if (r.ok) {
            setRankState({ status: 'done', positions: r.positions });
            onRankingUpdated?.();
          } else {
            setRankState({ status: 'error', message: r.message });
          }
        });
      }
      overAt.current = performance.now();
      setPhaseBoth('over');
      if (opts.expelled || opts.gaveUp) {
        say('二度と来るな！', 'stern');
        soundManager.expelled();
      } else {
        say('ありがとうございましたー', 'success');
        soundManager.victory();
        // 左右端から飛ばし、中央の称号やスコア数字に紙吹雪が重なりにくくする
        const colors = ['#ffe100', '#c0282d', '#ffffff'];
        confetti({ particleCount: 55, angle: 60, spread: 55, origin: { x: 0.1, y: 0.65 }, colors, disableForReducedMotion: true });
        confetti({ particleCount: 55, angle: 120, spread: 55, origin: { x: 0.9, y: 0.65 }, colors, disableForReducedMotion: true });
      }
    },
    [cfg, rule, settings, onRecord, onRankingUpdated, player],
  );

  const loop = () => {
    const s = g.current;
    const el = (performance.now() - s.lotStart) / 1000;
    const ratio = Math.max(0, 1 - el / s.limit);
    if (timerBar.current) {
      timerBar.current.style.width = `${ratio * 100}%`;
      timerBar.current.style.background = ratio < 0.35 ? '#ff5555' : '#ffe100';
    }
    if (timeLeftEl.current) {
      timeLeftEl.current.textContent = `${Math.max(0, s.limit - el).toFixed(1)}秒`;
      timeLeftEl.current.style.color = ratio < 0.35 ? '#ff5555' : '';
    }
    if (ratio <= 0) return timeout();
    // 残り時間わずか：拍子木で急かす（終盤ほど速く）
    const now = performance.now();
    if (ratio < 0.35 && now >= nextTickAt.current) {
      soundManager.tick();
      nextTickAt.current = now + (ratio < 0.15 ? 250 : 500);
    }
    rafId.current = requestAnimationFrame(loop);
  };

  const nextLot = () => {
    const s = g.current;
    if (s.idx >= s.calls.length) return finish();
    const call = s.calls[s.idx];
    s.limitMs = lotLimitMs(cfg, call);
    s.limit = s.limitMs / 1000;
    if (cfg.super) {
      s.typer = new MultiTyper(call.answers!);
    } else {
      s.typer = new Typer(call.kana);
      s.log.push({ k: '', t: [] });
    }
    say(pick(QUESTIONS), 'normal');
    setCounter('cooking');
    setCardState('');
    setRevealed('');
    const now = performance.now();
    if (s.idx === 0) s.startedAt = now;
    s.lotStart = now;
    setPhaseBoth('play');
    rerender();
    loop();
  };

  /** ロットを終える。ms はそのロットにかかった時間（記録と同じ値を使い、採点を一致させる） */
  const endLot = (ms: number) => {
    cancelAnimationFrame(rafId.current);
    g.current.typingMs += ms;
    return ms;
  };
  const lotElapsed = () => {
    const s = g.current;
    const now = pausedRef.current ? pausedAt.current : performance.now();
    const lastLot = !cfg.super && s.log.length ? s.log[s.log.length - 1] : null;
    const prev = lastLot && lastLot.t.length ? lastLot.t[lastLot.t.length - 1] : 0;
    return Math.max(prev, Math.max(0, Math.round(now - s.lotStart)));
  };

  const success = (t: number) => {
    const s = g.current;
    const ms = endLot(t);
    setPhaseBoth('serve');
    s.fastest = Math.min(s.fastest, ms);
    s.chain++;
    s.maxChain = Math.max(s.maxChain, s.chain);
    s.served++;
    const remainMs = Math.max(0, s.limitMs - ms);
    const gained = Math.round(lotScoreMs(cfg, s.typer!.typed.length, remainMs) * scoreMult);
    s.score += gained;
    soundManager.serve(remainMs / s.limitMs > 0.5);
    const call = s.calls[s.idx];
    setCardState('ok');
    if (cfg.super) setRevealed(`正解！ ${call.display}`);
    setVerdict(remainMs / s.limitMs > 0.5 ? pick(VERDICTS) : 'GOOD CALL');
    say(`${pick(['はい', 'はーい', 'あいよ', 'はい、どうぞ'])}（+${gained}）`, 'success');
    setCounter('served');
    setServeKey((k) => k + 1);
    s.idx++;
    rerender();
    later(nextLot, cfg.super ? 1300 : 900);
  };

  const timeout = () => {
    const s = g.current;
    endLot(cfg.super ? lotElapsed() : s.limitMs);
    setPhaseBoth('serve');
    soundManager.lotBreak();
    setCardState('ng');
    const call = s.calls[s.idx];
    if (cfg.super) setRevealed(`正解：${call.display}`);
    s.breaks++;
    s.chain = 0;
    setVerdict('ロット乱し！');
    setCounter('ng');
    say('ロットが乱れました…', 'stern');
    s.idx++;
    rerender();
    if (rule.maxBreaks !== null && s.breaks >= rule.maxBreaks) {
      later(() => finish({ expelled: 'breaks' }), 1000);
      return;
    }
    later(nextLot, cfg.super ? 2200 : 1300);
  };

  const onKey = (ch: string) => {
    const s = g.current;
    if (!s.typer) return;
    const t = lotElapsed();
    if (!cfg.super) {
      // 持ち時間を過ぎてからの入力は受け付けず、その場でロット乱しにする
      if (t >= s.limitMs) return timeout();
      const lot = s.log[s.log.length - 1];
      lot.k += ch;
      lot.t.push(t);
    }
    if (s.typer.input(ch)) {
      s.keys++;
      soundManager.keyStroke();
      if (s.typer.done) success(t);
      else rerender();
      return;
    }
    // ミスタイプ
    setShake(true);
    window.setTimeout(() => setShake(false), 250);
    s.miss++;
    soundManager.mistake();
    setVerdict('MISS…店主の眉が動いた');
    rerender();
    if (rule.maxMisses !== null && s.miss >= rule.maxMisses) {
      endLot(t);
      finish({ expelled: 'misses' });
    }
  };

  const start = () => {
    clearTimers();
    confetti.reset();
    const run = ++runId.current;
    g.current = newState();
    // 全国番付のセッションを取りに行く（カウントダウン中に間に合えば、サーバーのシードで出題する）
    const sessionReq = requestSession(settings.mode, settings.penalty);
    setResult(null);
    setRankState({ status: 'off' });
    setPaused(false);
    pausedRef.current = false;
    setCounter('cooking');
    setCardState('');
    setRevealed('');
    setVerdict('—');
    say('食券を拝見します', 'wait');
    setPhaseBoth('countdown');
    if (timerBar.current) timerBar.current.style.width = '100%';
    let n = 3;
    const tick = () => {
      if (n > 0) {
        setCountdown(n);
        soundManager.countdown();
        n--;
        later(tick, 700);
      } else {
        // 通信が遅いときは最大2秒待ち、それでも来なければ番付なしで始める
        Promise.race([sessionReq, new Promise<null>((r) => later(() => r(null), 2000))]).then((sess) => {
          if (run !== runId.current) return;
          if (sess) {
            g.current.calls = makeCalls(cfg, makeRng(sess.seed));
            g.current.session = sess;
          }
          setCountdown(0);
          soundManager.go();
          nextLot();
        });
      }
    };
    tick();
  };

  const togglePause = () => {
    if (phaseRef.current !== 'play') return;
    if (!pausedRef.current) {
      cancelAnimationFrame(rafId.current);
      pausedAt.current = performance.now();
      pausedRef.current = true;
      setPaused(true);
      soundManager.pause();
    } else {
      const pausedDur = performance.now() - pausedAt.current;
      g.current.lotStart += pausedDur;
      g.current.startedAt += pausedDur;
      pausedRef.current = false;
      setPaused(false);
      loop();
    }
  };

  const giveUp = () => {
    if (phaseRef.current !== 'play') return;
    const s = g.current;
    const end = Math.min(lotElapsed(), s.limitMs);
    if (!cfg.super && s.log.length) s.log[s.log.length - 1].end = end;
    endLot(end);
    pausedRef.current = false;
    setPaused(false);
    finish({ gaveUp: true });
  };

  // 画面を開いたらまずルール説明（intro）。開始ボタンで start()
  useEffect(() => () => {
    runId.current++;
    clearTimers();
    // 番付などへ移ったら紙吹雪も止める
    confetti.reset();
  }, []);

  // ---------- 入力 ----------
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Process' || e.isComposing) {
      if (phaseRef.current === 'play') setImeWarn(true);
      return;
    }
    setImeWarn(false);
    const p = phaseRef.current;
    if (p === 'intro') return; // RuleIntro 側で Enter / Space / Esc を受ける
    if (p === 'over') {
      if (e.repeat || performance.now() - overAt.current < 250) return;
      const onInteractive = e.target instanceof HTMLElement && !!e.target.closest('button, a, input, textarea, select');
      if (e.key === ' ') {
        if (onInteractive) return;
        e.preventDefault();
        start();
      } else if (e.key === 'Enter') {
        if (onInteractive) return;
        e.preventDefault();
        onShowBoard();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onQuit();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (e.repeat) return;
      e.preventDefault();
      if (p === 'play') togglePause();
      return;
    }
    if (pausedRef.current) return;
    if (p === 'play') {
      if (e.key === 'Enter') {
        // プレイ中の誤 Enter で背面ボタン（ギブアップ等）が押されるのを防ぐ
        e.preventDefault();
        return;
      }
      if (e.repeat) return;
      const ch = e.key.toLowerCase();
      if (ch.length === 1) {
        e.preventDefault();
        if (ch === ' ') return;
        onKey(ch);
      }
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // ---------- 表示 ----------
  const s = g.current;
  const typer = s.typer;
  // serve 中は直前のロットを表示し続ける
  const shownIdx = Math.min(phase === 'serve' || phase === 'over' ? s.idx - 1 : s.idx, s.calls.length - 1);
  const lotNo = Math.max(1, shownIdx + 1);
  const shownCall = shownIdx >= 0 ? s.calls[shownIdx] : undefined;
  const showCall = phase !== 'countdown' && typer;
  const rest = typer && !cfg.super ? typer.rest() : '';
  const kanaSrc = typer ? typer.src : '';
  const kanaDone = typer ? typer.kanaDone : 0;
  const [spacedDone, spacedRest] = !cfg.super && shownCall ? splitKanaByDone(shownCall.kana, kanaDone) : ['', ''];
  // プレイ中の正確率・打鍵速度（ロット中の経過時間も含める）
  const totalKeys = s.keys + s.miss;
  const liveAcc = totalKeys ? ((s.keys / totalKeys) * 100).toFixed(1) : '100.0';
  const liveNow = paused ? pausedAt.current : performance.now();
  const liveMs = s.typingMs + (phase === 'play' ? Math.max(0, liveNow - s.lotStart) : 0);
  const liveKps = liveMs > 0 ? (s.keys / (liveMs / 1000)).toFixed(2) : '0.00';
  const breaksLimit = rule.maxBreaks;

  if (phase === 'intro') {
    const steps = cfg.super
      ? [
          <>店主の「ニンニク入れますか？」の後、<b className="text-[#ffe100]">完成した丼の画像</b>が出ます。</>,
          <>その丼になるコールをローマ字で打ちます。トッピングの順番は自由、全部同じ量なら「全マシ」でも正解。ヤサイ普通は省略できます。</>,
          <>右の小さな丼（そのまま）と見比べて量を判断。打ち切ると丼が提供され、早いほど高得点です。</>,
          <>持ち時間を過ぎると<b className="text-[#ff5555]">ロット乱し</b>。正解が表示されて次のロットへ進みます。</>,
        ]
      : [
          <>店主の「ニンニク入れますか？」の後、<b className="text-[#ffe100]">あなたのコール</b>が表示されます。</>,
          <>表示どおりにローマ字で打ちます。次に押すキーは黄色で光ります。</>,
          <>打ち切ると丼が提供されます。残り時間が多いほど高得点です。</>,
          <>持ち時間（黄色のバー）を過ぎると<b className="text-[#ff5555]">ロット乱し</b>。ミスタイプは正確率と称号に響きます。</>,
        ];
    return (
      <div className="p-4 sm:p-5">
      <RuleIntro
        eyebrow="タイピング修行"
        title={ticket.name}
        chefLine={ticket.chefNote}
        steps={steps}
        rows={[
          { label: 'ロット数', value: `${cfg.lots}杯`, note: '全ロット提供で完飲完食' },
          {
            label: 'コール',
            value: cfg.super ? '画像から答える' : cfg.shuffle ? '順不同で出題' : '定番の順番',
            note: cfg.super ? '順不同・全マシOK' : cfg.shuffle ? 'マシ×6・チョモランマも出る' : 'ヤサイ→ニンニク→アブラ→カラメ',
          },
          {
            label: '退店ペナルティ',
            value: `${rule.name}（スコア×${rule.scoreRate.toFixed(1)}）`,
            note: rule.desc,
            tone: rule.maxBreaks !== null ? 'warn' : 'normal',
          },
          { label: '操作', value: 'Esc：一時休戦', note: '結果画面：Space もう一杯 / Enter 番付へ' },
        ]}
        startLabel="修行開始"
        backLabel="食券を選び直す"
        onStart={start}
        onBack={onQuit}
      />
      </div>
    );
  }

  return (
    <div className={`relative flex flex-col gap-3 p-3 sm:p-4 ${shake ? 'animate-jiro-shake' : ''}`}>
      {/* 上段：状況を1行に集約 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold">
        <span
          className={`px-2 py-0.5 rounded font-mplus font-black ${
            ticket.tone === 'blue'
              ? 'bg-[#2563eb] text-[#ffffff]'
              : ticket.tone === 'red' || ticket.tone === 'black'
                ? 'bg-[#b91c1c] text-[#ffffff]'
                : 'bg-[#ffe100] text-[#0e0e0e]'
          }`}
        >
          {ticket.name}
        </span>
        <span className="text-[#cec6aa]">
          ロット <b id="hudLot" className="font-mono-code text-base text-[#ffe100]">{lotNo}/{cfg.lots}</b>
        </span>
        <span className="text-[#cec6aa]">
          スコア <b id="hudScore" className="font-mono-code text-base text-[#ffffff]">{s.score}</b>
          <span className="font-mono-code text-xs ml-0.5">×{scoreMult.toFixed(1)}</span>
        </span>
        <span className="text-[#cec6aa]">
          ミス <b id="hudMiss" className="font-mono-code text-base text-[#ffb3ae]">{s.miss}{rule.maxMisses !== null ? `/${rule.maxMisses}` : ''}</b>
        </span>
        <span className="text-[#cec6aa]">
          乱し{' '}
          <b className={`font-mono-code text-base ${breaksLimit !== null && s.breaks >= breaksLimit - 1 ? 'text-[#ff5555]' : 'text-[#ffb3ae]'}`}>
            {s.breaks}
            {breaksLimit !== null ? `/${breaksLimit}` : ''}
          </b>
        </span>
        <span className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={phase !== 'play'}
            onClick={togglePause}
            className="px-2.5 py-1 bg-[#2a2a2a] hover:bg-[#353534] disabled:opacity-40 disabled:cursor-not-allowed text-[#e5e2e1] rounded font-mplus font-black text-xs cursor-pointer"
          >
            一時休戦 Esc
          </button>
          <button
            type="button"
            disabled={phase !== 'play'}
            onClick={giveUp}
            className="px-2.5 py-1 bg-[#970015] hover:bg-[#c0282d] disabled:opacity-40 disabled:cursor-not-allowed text-[#ffdad7] rounded font-mplus font-black text-xs cursor-pointer"
          >
            ギブアップ
          </button>
        </span>
      </div>

      {/* 店内：店主・吹き出し・提供カウンター（超ハードは出題の丼） */}
      <div className="flex items-center gap-3 bg-[#1c1b1b] border-2 border-[#353534] rounded-xl px-3 py-2">
        <div className="flex flex-col items-center shrink-0">
          <ChefPhoto mood={mood} className="w-14 h-14 rounded-full" ringClass="ring-2" />
          <span className="mt-1 text-xs font-mplus font-black text-[#ffe100] leading-none">店主</span>
        </div>
        <div
          key={bubbleKey}
          id="staffBubble"
          aria-live="polite"
          className="animate-pop flex-1 min-w-0 bg-[#201f1f] text-[#e5e2e1] px-3 py-2 rounded-lg border border-[#353534] text-sm sm:text-base font-black truncate"
        >
          {bubble}
        </div>
        {cfg.super && shownCall ? (
          <div className="flex items-end gap-2 shrink-0">
            <div className="w-40 sm:w-48 rounded-lg border-2 border-[#353534] bg-[radial-gradient(ellipse_at_50%_70%,#3a2a1c,#120e0b)]">
              <BowlView lv={shownCall.lv} seed={shownIdx + 1} />
            </div>
            <div className="w-14 text-center opacity-80">
              <BowlView lv={DEFAULT_LV} seed={999} />
              <span className="text-xs text-[#cec6aa] font-bold leading-none">基準</span>
            </div>
          </div>
        ) : (
          <div className="relative w-16 h-16 shrink-0" title={`提供 ${s.served}/${cfg.lots}杯`}>
            <svg aria-hidden="true" className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="46" stroke="#353534" strokeWidth="7" fill="transparent" />
              <circle
                cx="50"
                cy="50"
                r="46"
                stroke="#ffe100"
                strokeWidth="7"
                fill="transparent"
                strokeDasharray="289"
                strokeDashoffset={289 - (289 * s.served) / cfg.lots}
                strokeLinecap="round"
                className="transition-all duration-300"
              />
            </svg>
            <div
              key={serveKey}
              className={`absolute inset-1.5 rounded-full overflow-hidden border ${counter === 'ng' ? 'border-[#970015]' : 'border-[#ffe100]'} ${counter === 'served' ? 'animate-serve' : ''}`}
            >
              <RamenPhoto
                className={`w-full h-full transition-all duration-300 ${counter === 'cooking' ? 'brightness-75 saturate-75' : counter === 'ng' ? 'grayscale brightness-75' : ''}`}
                position="49% 60%"
              />
            </div>
          </div>
        )}
      </div>

      {/* 主役：コールと入力 */}
      <div
        id="callCard"
        className={`bg-[#0e0e0e] border-4 rounded-2xl px-4 py-5 text-center transition-colors ${
          cardState === 'ok' ? 'border-[#ffe100]' : cardState === 'ng' ? 'border-[#970015]' : 'border-[#353534]'
        } ${showCall ? '' : 'invisible'}`}
      >
        <div className="text-xs font-mplus font-black text-[#cec6aa]">{cfg.super ? 'この丼になるコールを答えよ（順不同・全マシOK）' : 'あなたのコール'}</div>
        <h1
          id="callDisplay"
          className={`font-dela text-[#ffe100] tracking-wider leading-tight drop-shadow-[2px_3px_0_#000000] break-all mt-1 ${
            cfg.super ? 'text-xl sm:text-2xl min-h-[1.3em]' : 'text-3xl sm:text-4xl min-h-[1.2em]'
          }`}
        >
          {cfg.super ? revealed : shownCall?.display}
        </h1>
        <p className="font-bold text-sm sm:text-base text-[#cec6aa] mt-1 tracking-widest min-h-[1.5em]">
          {cfg.super ? (
            <span className="text-[#ffe100]">{kanaSrc.slice(0, kanaDone)}</span>
          ) : (
            <>
              <span className="text-[#7c765a]">{spacedDone}</span>
              {spacedRest}
            </>
          )}
        </p>
        <div id="callRomaji" className="mt-2 font-mono-code font-black text-2xl sm:text-3xl tracking-widest break-all select-none min-h-[1.3em]">
          <span className="text-[#ffe100]">{typer?.typed}</span>
          {cardState === 'ng' && !cfg.super ? (
            <span className="text-[#ff5555]">{typer?.rest()}</span>
          ) : cfg.super ? (
            phase === 'play' && <span className="inline-block w-[0.7em] rounded bg-[#ffe100] animate-pulse">&nbsp;</span>
          ) : (
            <>
              {rest && <span className="cur inline-block px-[2px] -mx-[2px] rounded bg-[#ffe100] text-[#0e0e0e] shadow-[0_0_10px_#ffe100]">{rest.slice(0, 1)}</span>}
              <span className="text-[#cec6aa]/65">{rest.slice(1)}</span>
            </>
          )}
        </div>
        <div className="mt-4 h-2 bg-[#201f1f] border border-[#353534] rounded-full overflow-hidden">
          <div ref={timerBar} className="h-full w-full bg-[#ffe100]" />
        </div>
        <div className="mt-2 text-xs">
          <span id="verdict" aria-live="polite" className="font-mplus font-black tracking-wide text-[#ffe100]">{verdict}</span>
        </div>
      </div>

      {/* プレイ中の情報（キーボードは出さない） */}
      <div id="liveStats" className="grid grid-cols-5 gap-2">
        {[
          ['残り時間', <span key="t" ref={timeLeftEl}>-</span>, 'text-[#ffe100]'],
          ['連続正解', `${s.chain}杯`, 'text-[#ffe100]'],
          ['正確率', `${liveAcc}%`, 'text-[#ffffff]'],
          ['打鍵/秒', liveKps, 'text-[#ffffff]'],
          ['提供', `${s.served}/${cfg.lots}杯`, 'text-[#ffb3ae]'],
        ].map(([label, value, color]) => (
          <div key={label as string} className="bg-[#1c1b1b] border border-[#353534] rounded-lg py-2 text-center">
            <span className="block text-xs font-bold text-[#cec6aa]">{label}</span>
            <span className={`font-mono-code text-lg font-black ${color}`}>{value}</span>
          </div>
        ))}
      </div>

      {/* カウントダウン */}
      {phase === 'countdown' && countdown > 0 && (
        <div key={countdown} className="absolute inset-0 z-10 grid place-items-center bg-black/55 rounded-2xl pointer-events-none">
          <span className="font-dela text-[140px] text-[#ffe100] drop-shadow-[6px_6px_0_#000] animate-pop">{countdown}</span>
        </div>
      )}

      {imeWarn && (
        <div role="alert" className="absolute left-1/2 bottom-4 -translate-x-1/2 z-20 bg-[#970015] text-[#ffdad7] px-4 py-2 rounded-lg font-bold shadow-hard whitespace-nowrap">
          IMEがオンになっています。半角英数に切り替えてください。
        </div>
      )}

      {/* 一時休戦 */}
      {paused && (
        <div role="dialog" aria-modal="true" aria-label="一時休戦中" className="absolute inset-0 z-20 bg-black/80 rounded-2xl flex items-center justify-center p-4">
          <div className="bg-[#1c1b1b] border-4 border-[#ffe100] rounded-2xl p-6 max-w-md w-full shadow-hard-xl text-center">
            <h2 className="font-dela text-2xl text-[#ffe100] mb-2">一時休戦中</h2>
            <p className="text-xs text-[#cec6aa] mb-6 font-bold leading-relaxed">店主「おい！箸を止めるんじゃねえ！ロットが乱れるぞ！」</p>
            <div className="flex flex-col gap-3">
              <button type="button" onClick={togglePause} className="w-full py-3 bg-[#ffe100] text-[#0e0e0e] font-mplus font-black text-sm rounded-xl shadow-hard-lg active:translate-y-1 active:shadow-none hover:bg-[#ffe330] cursor-pointer">
                修行を再開する（Esc）
              </button>
              <button type="button" onClick={onQuit} className="w-full py-2.5 bg-[#2a2a2a] text-[#cec6aa] font-mplus font-black text-sm rounded-xl hover:bg-[#353534] cursor-pointer">
                食券購入へ戻る（記録なし）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 結果 */}
      {phase === 'over' && result && (
        <div role="dialog" aria-modal="true" aria-label="修行結果" className="absolute inset-0 z-20 bg-black/85 rounded-2xl flex p-3 overflow-y-auto">
          <div
            id="resultModal"
            className={`m-auto bg-[#1c1b1b] border-4 rounded-2xl px-5 py-4 max-w-xl w-full shadow-hard-xl text-center ${
              result.expelled || result.gaveUp ? 'border-[#970015]' : 'border-[#ffe100]'
            }`}
          >
            <div className={`inline-block px-4 py-1.5 font-mplus font-black text-sm rounded-full mb-2 shadow ${result.expelled || result.gaveUp ? 'bg-[#970015] text-[#ffdad7]' : 'bg-[#ffe100] text-[#0e0e0e]'}`}>
              {result.expelled ? '強制退店処分' : result.gaveUp ? 'ギブアップ退店' : '★ ロット完走！完飲完食 ★'}
            </div>
            <div className="text-xs text-[#cec6aa] font-bold">食券：{ticket.name} ／ ペナルティ：{rule.name}</div>
            <div className="text-xs text-[#cec6aa] font-bold mt-2">あなたの称号</div>
            <h2 id="resRank" className={`font-dela text-4xl sm:text-5xl tracking-wider mb-1 drop-shadow-[2px_2px_0_#000] ${result.expelled || result.gaveUp ? 'text-[#ff5555]' : 'text-[#ffe100]'}`}>
              {result.rank}
            </h2>
            <p className="text-xs text-[#cec6aa] font-bold mb-3">{result.rankComment}</p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 bg-[#0e0e0e] px-3 py-2.5 rounded-xl border border-[#353534] mb-3 text-center">
              {[
                ['スコア', String(result.score), 'text-[#ffe100]'],
                ['打鍵/秒', result.kps.toFixed(2), 'text-[#ffffff]'],
                ['正確率', `${result.accuracy.toFixed(1)}%`, 'text-[#ffffff]'],
                ['ミス', String(result.misses), 'text-[#ffb3ae]'],
                ['ロット乱し', String(result.breaks), 'text-[#ffb3ae]'],
                ['最速コール', result.fastestMs !== null ? `${(result.fastestMs / 1000).toFixed(2)}秒` : '-', 'text-[#ffe100]'],
              ].map(([label, value, color]) => (
                <div key={label}>
                  <span className="text-xs text-[#cec6aa] block font-bold">{label}</span>
                  <span className={`font-mono-code text-lg font-black ${color}`}>{value}</span>
                </div>
              ))}
            </div>
            {result.isBest && <div className="mb-3 py-1 bg-[#ffe100] text-[#0e0e0e] font-mplus font-black text-sm rounded">🏆 自己ベスト更新！</div>}
            <RankLine state={rankState} name={player.name} />
            <div className="flex flex-col sm:flex-row gap-3">
              <button type="button" onClick={start} className="flex-1 py-3 px-4 bg-[#ffe100] hover:bg-[#ffe330] text-[#0e0e0e] font-mplus font-black text-sm rounded-xl shadow-hard-lg active:translate-y-1 active:shadow-none cursor-pointer">
                もう一杯（Space）
              </button>
              <button type="button" onClick={onShowBoard} className="py-3 px-4 bg-[#2a2a2a] hover:bg-[#353534] text-[#e5e2e1] font-mplus font-black text-sm rounded-xl cursor-pointer">
                完飲番付へ（Enter）
              </button>
              <button type="button" onClick={onQuit} className="py-3 px-4 bg-[#2a2a2a] hover:bg-[#353534] text-[#e5e2e1] font-mplus font-black text-sm rounded-xl cursor-pointer">
                食券購入（Esc）
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** 結果画面の「全国完飲番付」への登録状況 */
const RankLine: React.FC<{ state: RankState; name: string }> = ({ state, name }) => {
  if (state.status === 'off') return null;
  const text =
    state.status === 'sending' ? '全国完飲番付に登録中…'
    : state.status === 'optout' ? '全国完飲番付には参加していません（常連カードで変更できます）'
    : state.status === 'gaveup' ? 'ギブアップは全国完飲番付に載りません'
    : state.status === 'unranked' ? '通信できなかったため、今回は全国完飲番付に載りません'
    : state.status === 'error' ? `全国完飲番付に登録できませんでした：${state.message}`
    : null;
  return (
    <div id="rankLine" className="mb-3 px-3 py-1.5 rounded-lg bg-[#0e0e0e] border border-[#353534] text-xs font-bold text-[#cec6aa]">
      {text ?? (
        state.status === 'done' && (
          <>
            <span className="text-[#ffe100]">全国完飲番付</span>（{name}）：
            {PERIODS.map((p) => (
              <span key={p.id} className="inline-block mx-1.5">
                {p.label} <b className="text-[#ffffff] font-mono-code">{state.positions[p.id] ?? '-'}</b>位
              </span>
            ))}
          </>
        )
      )}
    </div>
  );
};
