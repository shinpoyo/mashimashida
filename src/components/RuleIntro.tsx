import React, { useEffect, useRef } from 'react';
import { Icon } from './Icon';
import { ChefPhoto } from './JiroArt';

export interface RuleRow {
  label: string;
  value: React.ReactNode;
  /** 補足（小さく表示） */
  note?: string;
  tone?: 'normal' | 'warn';
}

interface RuleIntroProps {
  /** 画面名（タイピング修行） */
  eyebrow: string;
  title: string;
  /** 店主のひとこと */
  chefLine: string;
  /** 遊び方（実際の手順なので番号付きで表示） */
  steps: React.ReactNode[];
  /** この回の条件 */
  rows: RuleRow[];
  startLabel: string;
  backLabel: string;
  onStart: () => void;
  onBack: () => void;
}

/** ゲーム開始前のルール説明。開始ボタンを最上部に置く。Enter / Space で開始、Esc で戻る */
export const RuleIntro: React.FC<RuleIntroProps> = ({ eyebrow, title, chefLine, steps, rows, startLabel, backLabel, onStart, onBack }) => {
  const startRef = useRef(onStart);
  const backRef = useRef(onBack);
  startRef.current = onStart;
  backRef.current = onBack;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;
      const onInteractive = e.target instanceof HTMLElement && !!e.target.closest('button, a, summary, input, textarea, select');
      if ((e.key === 'Enter' || e.key === ' ') && !onInteractive) {
        e.preventDefault();
        startRef.current();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        backRef.current();
      }
    };
    // 前の画面で押した Enter がそのまま開始にならないよう、少し遅らせて受け付ける
    const id = window.setTimeout(() => window.addEventListener('keydown', h), 150);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', h);
    };
  }, []);

  return (
    <div id="ruleIntro" className="flex flex-col w-full gap-4 p-1">
      {/* 店主の前置き */}
      <div className="flex items-center gap-3">
        <ChefPhoto mood="normal" className="w-14 h-14 rounded-full" ringClass="ring-2" />
        <div className="min-w-0">
          <span className="text-xs font-mono-code font-bold text-[#cec6aa] tracking-widest">{eyebrow}</span>
          <h1 className="font-dela text-2xl sm:text-3xl text-[#ffe100] leading-tight drop-shadow-[2px_2px_0_#000]">{title}</h1>
          <p className="text-xs sm:text-sm font-bold text-[#e5e2e1]">店主「{chefLine}」</p>
        </div>
      </div>

      {/* 開始ボタン：開いてすぐ見える位置 */}
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          id="ruleStartBtn"
          onClick={onStart}
          className="flex-1 py-3 px-6 rounded-xl bg-[#ffe100] hover:bg-[#ffe330] text-[#0e0e0e] font-dela text-lg tracking-wider shadow-hard-lg active:translate-y-1 active:shadow-none transition-all flex items-center justify-center gap-3 cursor-pointer"
        >
          <Icon name="sports_kabaddi" className="text-2xl" />
          {startLabel}（Enter / Space）
        </button>
        <button type="button" onClick={onBack} className="py-3 px-5 rounded-xl bg-[#2a2a2a] hover:bg-[#353534] text-[#cec6aa] font-mplus font-black text-sm cursor-pointer">
          {backLabel}（Esc）
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* 遊び方 */}
        <div className="md:col-span-7 bg-[#1c1b1b] border-2 border-[#353534] rounded-xl p-4">
          <h2 className="font-dela text-sm text-[#e5e2e1] mb-3 flex items-center gap-2">
            <Icon name="menu_book" className="text-[#ffe100] text-lg" />
            遊び方
          </h2>
          <ol className="flex flex-col gap-2">
            {steps.map((step, i) => (
              <li key={i} className="flex gap-2.5 items-start">
                <span className="shrink-0 w-6 h-6 rounded bg-[#ffe100] text-[#0e0e0e] font-mplus font-black text-xs flex items-center justify-center">{i + 1}</span>
                <span className="text-[13px] font-bold text-[#e5e2e1] leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs font-bold text-[#cec6aa]">
            ※IME はオフ（半角英数）に。ローマ字は shi/si・tsu/tu・nn/n などの表記ゆれに対応しています。
          </p>
        </div>

        {/* この回の条件 */}
        <div className="md:col-span-5 bg-[#0e0e0e] border-2 border-[#353534] rounded-xl p-4">
          <h2 className="font-dela text-sm text-[#e5e2e1] mb-1 flex items-center gap-2">
            <Icon name="gavel" className="text-[#ffb3ae] text-lg" />
            今回の条件
          </h2>
          <dl className="flex flex-col divide-y divide-[#2a2a2a]">
            {rows.map((r) => (
              <div key={r.label} className="py-2 grid grid-cols-[5.5rem_1fr] gap-2 items-baseline">
                <dt className="text-xs font-bold text-[#cec6aa]">{r.label}</dt>
                <dd className="min-w-0">
                  <span className={`font-mplus font-black text-sm ${r.tone === 'warn' ? 'text-[#ffb4ab]' : 'text-[#ffe100]'}`}>{r.value}</span>
                  {r.note && <span className="block text-xs font-bold text-[#cec6aa] leading-snug">{r.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
};
