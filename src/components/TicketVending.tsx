import React, { useState, useEffect } from 'react';
import { Icon } from './Icon';
import { AdSlot } from './AdSlot';
import { GameMode, GameSettings, PenaltyId, UserStats } from '../types/game';
import { TICKET_CONFIGS, PENALTY_RULES, PENALTY_BY_ID, MODE_ORDER } from '../data/shop';
import { MODES } from '../engine/calls';
import { soundManager } from '../utils/audio';
import { TicketPhoto } from './JiroArt';

interface TicketVendingProps {
  initialSettings: GameSettings;
  bestScores: UserStats['bestScores'];
  onStartGame: (settings: GameSettings) => void;
  /** false の間（修行ポップアップ表示中）はキー操作を受け付けない */
  active: boolean;
}

const TONE_STYLES = {
  blue: {
    badge: 'bg-[#2563eb] text-[#ffffff]',
    name: 'text-[#ffffff]',
    price: 'text-[#e5e2e1]',
    keyOn: 'border-[#60a5fa] text-[#93c5fd]',
    on: 'border-[#60a5fa] shadow-[0_0_12px_rgba(96,165,250,0.3)]',
    hover: 'hover:border-[#60a5fa]',
    bg: 'bg-[#2a2929]',
  },
  yellow: {
    badge: 'bg-[#ffe100] text-[#0e0e0e]',
    name: 'text-[#ffffff]',
    price: 'text-[#e5e2e1]',
    keyOn: 'border-[#ffe100] text-[#ffe100]',
    on: 'border-[#ffe100] shadow-[0_0_12px_rgba(255,225,0,0.3)]',
    hover: 'hover:border-[#ffe100]',
    bg: 'bg-[#2a2929]',
  },
  gold: {
    badge: 'bg-[#ffe100] text-[#0e0e0e]',
    name: 'text-[#ffffff]',
    price: 'text-[#e5e2e1]',
    keyOn: 'border-[#ffe100] text-[#ffe100]',
    on: 'border-[#ffe100] shadow-[0_0_12px_rgba(255,225,0,0.3)]',
    hover: 'hover:border-[#ffe100]',
    bg: 'bg-[#2a2929]',
  },
  red: {
    badge: 'bg-[#b91c1c] text-[#ffffff]',
    name: 'text-[#ffb3ae]',
    price: 'text-[#e5e2e1]',
    keyOn: 'border-[#ff6b6b] text-[#ffb3ae]',
    on: 'border-[#ff6b6b] shadow-[0_0_12px_rgba(255,107,107,0.3)]',
    hover: 'hover:border-[#ff6b6b]',
    bg: 'bg-[#2a2929]',
  },
  black: {
    badge: 'bg-[#93000a] text-[#ffdad6]',
    name: 'text-[#ffb4ab]',
    price: 'text-[#ffb4ab]',
    keyOn: 'border-[#ff5555] text-[#ffb4ab]',
    on: 'border-[#ff5555] shadow-[0_0_12px_rgba(255,85,85,0.4)]',
    hover: 'hover:border-[#ff5555]',
    bg: 'bg-[#0e0e0e]',
  },
} as const;

/** 退店ペナルティの選択色（厳しさに応じて段階的に警告色へ変化させる） */
const PENALTY_ON_STYLES: Record<PenaltyId, { card: string; rate: string; desc: string }> = {
  none: { card: 'bg-[#353534] border-[#ffe100] text-[#ffffff]', rate: 'text-[#ffe100]', desc: 'text-[#e5e2e1]' },
  break3: { card: 'bg-[#4a2b12] border-[#f59e0b] text-[#fef3c7]', rate: 'text-[#fde68a]', desc: 'text-[#fde68a]' },
  break1: { card: 'bg-[#7f1d1d] border-[#fca5a5] text-[#fee2e2]', rate: 'text-[#ffe100]', desc: 'text-[#fecaca]' },
  oni: { card: 'bg-[#970015] border-[#ff6b6b] text-[#ffdad7]', rate: 'text-[#ffe100]', desc: 'text-[#ffdad7]' },
};

export const TicketVending: React.FC<TicketVendingProps> = ({ initialSettings, bestScores, onStartGame, active }) => {
  const [selectedMode, setSelectedMode] = useState<GameMode>(initialSettings.mode);
  const [penalty, setPenalty] = useState<PenaltyId>(initialSettings.penalty);
  const [issuedMessage, setIssuedMessage] = useState<string>(`${TICKET_CONFIGS[initialSettings.mode].name} を選択中`);
  const [showIssuedBadge, setShowIssuedBadge] = useState<boolean>(false);

  const currentConfig = TICKET_CONFIGS[selectedMode];
  const mode = MODES[selectedMode];
  const rule = PENALTY_BY_ID[penalty];

  const handleSelectMode = (m: GameMode) => {
    setSelectedMode(m);
    const cfg = TICKET_CONFIGS[m];
    soundManager.ticketSelect();
    setIssuedMessage(`${cfg.name} の食券ボタンを押下 (${cfg.noddle})`);
    setShowIssuedBadge(true);
    setTimeout(() => setShowIssuedBadge(false), 2200);
  };

  const handleStart = () => {
    soundManager.ticketIssue();
    onStartGame({ mode: selectedMode, penalty });
  };

  // キーボード: 数字キーで食券選択、Enter で着席
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;
      const onInteractive = e.target instanceof HTMLElement && !!e.target.closest('button, a, summary, input, textarea, select');
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
      const idx = Number(e.key) - 1;
      if (Number.isInteger(idx) && idx >= 0 && idx < MODE_ORDER.length) {
        handleSelectMode(MODE_ORDER[idx]);
        return;
      }
      if (e.key === 'Enter' && !onInteractive) {
        e.preventDefault();
        handleStart();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedMode, penalty, active]);

  // スマホ・タブレット（画面を指で触る端末）では、キーボードがないので打てない
  const [noKeyboard] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches,
  );

  return (
    <div className="flex flex-col w-full pb-16">
      {noKeyboard && (
        <div
          role="note"
          className="mb-3 rounded-xl border-2 border-[#ffb3ae] bg-[#2a1a19] p-3 text-sm font-bold text-[#ffd9d6] leading-relaxed"
        >
          このゲームはキーボードで遊びます。スマホやタブレットでは打てないので、パソコンで開いてください。
          スマホで遊べる作品は
          <a className="underline text-[#ffe100] mx-1" href="https://shinpoyo.com/works/">作品一覧</a>
          にあります。
        </div>
      )}
      {/* 開始バー：画面を開いてすぐ見える位置に置く（主役の黄色ボタンが際立つよう外枠は控えめに） */}
      <div
        id="startBar"
        className="w-full bg-[#1c1b1b] rounded-xl p-3 sm:p-4 shadow-hard-lg mb-5 flex flex-col md:flex-row items-stretch md:items-center gap-4 border-2 border-[#4c4732] border-l-4 border-l-[#ffe100]"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <TicketPhoto mode={selectedMode} className="w-20 h-12 rounded-lg border border-[#353534] shrink-0" />
          <div className="min-w-0">
            <span className="text-xs text-[#cec6aa] font-bold block">選択中の食券</span>
            <div className="flex items-baseline gap-2 flex-wrap">
              <h1 className="font-dela text-xl text-[#ffffff] leading-tight">{currentConfig.name}</h1>
              <span className={`inline-block px-2 py-0.5 rounded text-xs font-mplus font-black ${TONE_STYLES[currentConfig.tone].badge}`}>
                {currentConfig.badge}
              </span>
              <span className="text-xs font-bold text-[#cec6aa]">
                {mode.lots}ロット ／ コール：{currentConfig.speedTarget} ／ 退店ペナルティ「{rule.name}」 ／ スコア×{rule.scoreRate.toFixed(1)}
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={handleStart}
          type="button"
          id="startBtn"
          className="shrink-0 py-3 px-6 rounded-xl bg-[#ffe100] hover:bg-[#ffe330] text-[#0e0e0e] font-dela text-lg tracking-wider transition-all duration-150 shadow-hard-lg active:translate-y-1 active:shadow-none flex items-center justify-center gap-3 cursor-pointer"
        >
          <Icon name="sports_kabaddi" className="text-2xl" />
          <span>着席して修行開始（Enter）</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT VENDING MACHINE CONSOLE (7 Cols) */}
        <div className="lg:col-span-7 flex flex-col gap-4 bg-[#1c1b1b] rounded-xl p-4 sm:p-5 shadow-xl border-2 border-[#353534] relative overflow-hidden">
          <div className="bg-[#353534] rounded-lg p-3 flex items-center justify-between shadow-sm">
            <div className="flex items-center gap-2">
              <Icon name="confirmation_number" className="text-[#ffe100] text-2xl" />
              <div className="flex flex-col">
                <span className="font-dela text-base text-[#ffffff] tracking-wide">食券売機</span>
                <span className="font-mono-code text-xs text-[#cec6aa] tracking-widest font-bold">AUTOMATIC TICKET VENDING SYSTEM</span>
              </div>
            </div>
            <span className="text-xs font-bold text-[#cec6aa] hidden sm:inline">
              キー <kbd className="kbd">1</kbd>〜<kbd className="kbd">{MODE_ORDER.length}</kbd> で選択
            </span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="font-bold text-xs text-[#cec6aa] uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-1.5 h-3 bg-[#ffe100] rounded-xs inline-block" />
              主食券（タイピング難易度選択）
            </span>
            <span className="text-xs font-bold text-[#ffb3ae]">※一人一杯厳守・ロット乱し禁止</span>
          </div>

          <div className="flex flex-col gap-3 flex-1 justify-center">
            {MODE_ORDER.map((m, i) => {
              const t = TICKET_CONFIGS[m];
              const s = TONE_STYLES[t.tone];
              const selected = selectedMode === m;
              const best = bestScores[m];
              return (
                <button
                  key={m}
                  type="button"
                  data-mode={m}
                  aria-pressed={selected}
                  onClick={() => handleSelectMode(m)}
                  className={`group w-full text-left grid grid-cols-[auto_1fr_auto] items-center gap-x-3 p-3.5 rounded-lg cursor-pointer transition-all duration-150 shadow-md select-none border-2 ${
                    selected ? `bg-[#353534] ${s.on}` : `${s.bg} border-[#4c4732] hover:bg-[#353534] ${s.hover}`
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded bg-[#0e0e0e] border font-dela text-sm flex items-center justify-center ${
                      selected ? s.keyOn : 'border-[#4c4732] text-[#cec6aa]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className={`font-dela text-xl leading-tight ${s.name}`}>{t.name}</h2>
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-mplus font-black ${s.badge}`}>{t.badge}</span>
                    </div>
                    <p className="text-xs text-[#cec6aa] mt-0.5 font-bold">
                      {t.noddle} / {t.desc}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className={`block font-mono-code text-lg font-bold ${s.price}`}>¥{t.price.toLocaleString()}</span>
                    <span className={`block text-xs font-mono-code font-bold whitespace-nowrap ${best ? 'text-[#ffffff]' : 'text-[#cec6aa]'}`}>
                      {best ? `ベスト ${best.score}` : '未挑戦'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Ticket Dispenser Tray */}
          <div className="bg-[#0e0e0e] rounded-lg p-3 shadow-inner flex items-center justify-between border border-[#353534]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded bg-[#201f1f] flex items-center justify-center text-[#cec6aa] shadow-sm">
                <Icon name="receipt_long" />
              </div>
              <div>
                <div className="font-mplus font-black text-xs text-[#e5e2e1]">発券トレイ</div>
                <div className="text-xs font-bold text-[#cec6aa]" id="issuedMessage" aria-live="polite">{issuedMessage}</div>
              </div>
            </div>
            {showIssuedBadge && (
              <div className="px-3 py-1 bg-[#ffe100] text-[#0e0e0e] font-mplus font-black text-xs rounded shadow-md animate-pop">食券排出完了！</div>
            )}
          </div>
        </div>

        {/* RIGHT: BOWL PREVIEW & PENALTY */}
        <div className="lg:col-span-5 flex flex-col">
          <div className="bg-[#1c1b1b] rounded-xl p-4 sm:p-5 shadow-xl flex flex-col gap-3.5 border-2 border-[#353534] h-full">
            <div className="flex items-center justify-between pb-2 border-b border-[#353534]">
              <div className="flex flex-col">
                <span className="text-xs text-[#cec6aa] font-bold uppercase tracking-wider">選択中の食券仕様</span>
                <h2 className="font-dela text-2xl text-[#ffffff] leading-tight">{currentConfig.name}</h2>
              </div>
              <span className="px-2.5 py-1 rounded bg-[#353534] text-[#ffffff] font-mono-code text-sm font-bold border border-[#4c4732]">
                {currentConfig.noddle}
              </span>
            </div>

            {/* 食券ごとのラーメン写真（1200x655 の元比率を保ち、バーを被せずに全体を見せる） */}
            <div className="flex flex-col gap-2">
              <div className="relative w-full aspect-[1200/655] rounded-xl overflow-hidden shadow-md border border-[#353534] bg-[#0e0e0e]">
                <TicketPhoto key={selectedMode} mode={selectedMode} className="w-full h-full animate-fade-in" />
              </div>
              <div className="flex items-center gap-2 bg-[#0e0e0e] px-3 py-2 rounded-lg border border-[#353534]">
                <Icon name="psychology_alt" className="text-[#ffb3ae] text-lg shrink-0" />
                <span className="text-xs font-mplus font-black text-[#e5e2e1]">
                  店主の目線: <span className="text-[#ffe100]">{currentConfig.chefNote}</span>
                </span>
              </div>
            </div>

            {/* Exit Penalty Selector */}
            <div className="flex flex-col gap-2 pt-1 mt-auto">
              <span className="text-xs font-bold text-[#cec6aa] uppercase tracking-wider flex items-center gap-1.5">
                <Icon name="gavel" className="text-sm text-[#ffb3ae]" />
                退店ペナルティ（店主の厳しさ）
              </span>
              <div className="grid grid-cols-2 gap-2">
                {PENALTY_RULES.map((p) => {
                  const on = penalty === p.id;
                  const ps = PENALTY_ON_STYLES[p.id];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-penalty={p.id}
                      aria-pressed={on}
                      onClick={() => {
                        soundManager.uiClick();
                        setPenalty(p.id);
                      }}
                      className={`flex flex-col items-start p-2 rounded-lg border text-left cursor-pointer transition-all ${
                        on ? ps.card : 'bg-[#201f1f] border-[#353534] text-[#e5e2e1] hover:bg-[#2a2a2a]'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between">
                        <span className="font-mplus font-black text-xs">{p.name}</span>
                        <span className={`font-mono-code text-xs font-bold ${on ? ps.rate : 'text-[#cec6aa]'}`}>×{p.scoreRate.toFixed(1)}</span>
                      </span>
                      <span className={`text-xs font-bold leading-tight mt-0.5 ${on ? ps.desc : 'text-[#cec6aa]'}`}>{p.desc}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[#cec6aa] font-bold">※厳しいほどスコア倍率アップ。IME はオフ（半角英数）にしてください。</p>
            </div>
          </div>
        </div>
      </div>

      {/* Glossary（2カラムの下に全幅配置して左右の高さを揃え、見やすく整理） */}
      <details open className="mt-5 bg-[#0e0e0e] rounded-xl p-4 shadow-md border border-[#353534] text-xs font-bold group">
        <summary className="font-dela text-sm text-[#e5e2e1] cursor-pointer flex items-center gap-2">
          <Icon name="menu_book" className="text-[#ffe100]" />
          コール用語集
        </summary>
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 mt-3 text-[#cec6aa]">
          {[
            ['ヤサイ', '茹でたモヤシとキャベツ'],
            ['ニンニク', '刻みニンニク'],
            ['アブラ', '背脂'],
            ['カラメ', 'カエシ追加で味濃いめ'],
            ['マシ〜マシ×6', '増量の段階'],
            ['チョモランマ', '限界突破盛り'],
            ['スクナメ', '少なめ'],
            ['全マシ', '全トッピングをマシ'],
            ['そのままで', 'トッピングなし'],
          ].map(([term, meaning]) => (
            <div key={term} className="flex items-baseline gap-2 border-b border-[#1c1b1b] pb-1">
              <dt className="text-[#ffe100] shrink-0">{term}</dt>
              <dd className="text-[#cec6aa]">{meaning}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[#cec6aa]">ローマ字は shi/si・tsu/tu・nn/n・っ（子音重ね/ltu）など一般的な表記に対応。</p>
      </details>
      <AdSlot className="mt-8" />
    </div>
  );
};
