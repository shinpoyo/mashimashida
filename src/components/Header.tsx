import React, { useState, useEffect } from 'react';
import { RANKING_ENABLED } from '../utils/ranking';
import { Icon } from './Icon';
import { ScreenType } from '../types/game';
import { soundManager } from '../utils/audio';
import { PlayerAvatar } from './PlayerAvatar';
import type { PlayerAvatar as Avatar } from '../data/player';
import { LogoMark } from './Logo';

interface HeaderProps {
  currentScreen: ScreenType;
  onNavigate: (screen: ScreenType) => void;
  bowlsCleared: number;
  playerName: string;
  avatar: Avatar;
}

export const Header: React.FC<HeaderProps> = ({ currentScreen, onNavigate, bowlsCleared, playerName, avatar }) => {
  const [isMuted, setIsMuted] = useState(soundManager.getMuted());
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleToggleSound = () => {
    const muted = soundManager.toggleMute();
    setIsMuted(muted);
    if (!muted) {
      soundManager.uiClick();
    }
  };

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const formattedCups = String(bowlsCleared).padStart(3, '0');

  return (
    <header className="fixed top-0 left-0 w-full z-50 bg-[#0e0e0e] border-b-4 border-[#353534] shadow-[0_6px_0_#000000]">
      {/* 上部ステータス帯（黒基調＋黄文字に抑え、開始ボタンの黄色を主役にする） */}
      <div className="bg-[#181716] text-[#ffe100] py-1 px-4 border-b border-[#353534]">
        <div className="max-w-[920px] mx-auto flex items-center justify-between text-xs font-bold font-mplus">
          <span className="flex items-center gap-1.5 font-mplus font-black text-xs tracking-wider uppercase">
            <Icon name="warning" className="text-sm text-[#ffe100]" />
            ロット乱し厳禁 ・ 私語厳禁
          </span>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-block text-xs text-[#cec6aa] font-mono-code font-bold tracking-wider">
              MASHIMASHI TYPING LEAGUE
            </span>
            {RANKING_ENABLED && (
              <span className="text-xs bg-[#ffe100]/15 text-[#ffe100] border border-[#ffe100]/40 px-2 py-0.5 rounded font-mplus font-black">
                全国完飲番付 開催中
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Navigation Bar */}
      <div className="h-16 max-w-[920px] mx-auto px-4 flex items-center justify-between gap-3">
        {/* Logo and Brand Title */}
        <button
          type="button"
          className="flex items-center gap-2.5 shrink-0 cursor-pointer select-none text-left rounded-lg"
          onClick={() => onNavigate('ticket-vending')}
        >
          <LogoMark className="h-10 w-10 drop-shadow-[2px_2px_0_#000]" decorative />
          <span className="flex flex-col">
            <span className="font-dela text-lg text-[#ffe100] tracking-wider leading-none drop-shadow-[2px_2px_0_#000000]">
              マシマシ打
            </span>
            <span className="font-mono-code text-xs text-[#cec6aa] tracking-widest uppercase mt-0.5 font-bold">
              RAMEN COMBAT TYPER
            </span>
          </span>
        </button>

        {/* Center Screen Tabs */}
        <nav aria-label="画面切り替え" className="hidden lg:flex items-center gap-1 p-1 bg-[#1c1b1b] rounded-lg border-2 border-[#353534]">
          <button
            type="button"
            aria-current={currentScreen === 'ticket-vending' ? 'page' : undefined}
            onClick={() => onNavigate('ticket-vending')}
            className={`px-3 py-1.5 rounded transition-all whitespace-nowrap text-sm cursor-pointer ${
              currentScreen === 'ticket-vending'
                ? 'bg-[#ffe100] text-[#0e0e0e] font-mplus font-black shadow-[0_3px_0_#000000]'
                : 'text-[#cec6aa] font-bold hover:bg-[#2a2a2a] hover:text-[#e5e2e1]'
            }`}
          >
            食券購入
          </button>
          <button
            type="button"
            aria-current={currentScreen === 'leaderboard' ? 'page' : undefined}
            onClick={() => onNavigate('leaderboard')}
            className={`px-3 py-1.5 rounded transition-all whitespace-nowrap text-sm cursor-pointer ${
              currentScreen === 'leaderboard'
                ? 'bg-[#ffe100] text-[#0e0e0e] font-mplus font-black shadow-[0_3px_0_#000000]'
                : 'text-[#cec6aa] font-bold hover:bg-[#2a2a2a] hover:text-[#e5e2e1]'
            }`}
          >
            完飲番付
          </button>
          <button
            type="button"
            aria-current={currentScreen === 'regular-card' ? 'page' : undefined}
            onClick={() => onNavigate('regular-card')}
            className={`px-3 py-1.5 rounded transition-all whitespace-nowrap text-sm cursor-pointer ${
              currentScreen === 'regular-card'
                ? 'bg-[#ffe100] text-[#0e0e0e] font-mplus font-black shadow-[0_3px_0_#000000]'
                : 'text-[#cec6aa] font-bold hover:bg-[#2a2a2a] hover:text-[#e5e2e1]'
            }`}
          >
            常連カード
          </button>
        </nav>

        {/* Right Section Tools */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Bowl Counter */}
          <div className="hidden sm:flex items-center gap-2 bg-[#2a2a2a] border-2 border-[#353534] px-2.5 py-1 rounded shadow-inner">
            <Icon name="ramen_dining" className="text-[#ffe100] text-lg" />
            <div className="flex flex-col leading-none">
              <span className="text-xs text-[#cec6aa] font-bold">通算完飲</span>
              <span className="font-mono-code text-sm font-bold text-[#ffffff]">
                {formattedCups}
                <span className="text-xs font-bold text-[#cec6aa] ml-0.5">杯</span>
              </span>
            </div>
          </div>

          {/* Sound & Screen Toggles */}
          <div className="flex items-center gap-1 bg-[#1c1b1b] p-1 rounded border border-[#353534]">
            <button
              aria-label={isMuted ? '効果音をオンにする' : '効果音をオフにする'}
              aria-pressed={!isMuted}
              className="w-8 h-8 rounded flex items-center justify-center text-[#cec6aa] hover:text-[#e5e2e1] hover:bg-[#2a2a2a] transition-colors cursor-pointer"
              title={isMuted ? '効果音をONにする' : '効果音をOFFにする'}
              type="button"
              onClick={handleToggleSound}
            >
              <Icon name={isMuted ? 'volume_off' : 'volume_up'} className="text-lg" />
            </button>
            <button
              aria-label={isFullscreen ? '全画面表示を解除する' : '全画面表示にする'}
              aria-pressed={isFullscreen}
              className="w-8 h-8 rounded flex items-center justify-center text-[#cec6aa] hover:text-[#e5e2e1] hover:bg-[#2a2a2a] transition-colors cursor-pointer"
              title="全画面表示切替"
              type="button"
              onClick={handleToggleFullscreen}
            >
              <Icon name={isFullscreen ? 'fullscreen_exit' : 'fullscreen'} className="text-lg" />
            </button>
          </div>

          {/* プレイヤー（常連客）。店主とは別人なので、自分のアイコンと名前を表示 */}
          <button
            type="button"
            id="playerChip"
            className="flex items-center gap-2 pl-3 border-l border-[#353534] cursor-pointer group"
            onClick={() => onNavigate('regular-card')}
            title="常連カード（あなたのプロフィール）を開く"
          >
            <PlayerAvatar avatar={avatar} size={34} />
            <span className="hidden md:flex flex-col items-start leading-tight">
              <span className="text-xs text-[#cec6aa] font-bold">あなた（常連客）</span>
              <span className="text-xs font-mplus font-black text-[#e5e2e1] group-hover:text-[#ffe100] max-w-[8rem] truncate">{playerName}</span>
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Screen Tabs Bottom Bar */}
      <nav aria-label="画面切り替え（モバイル）" className="lg:hidden flex items-center justify-around px-2 py-1.5 bg-[#1c1b1b] border-t border-[#353534] overflow-x-auto">
        <button
          type="button"
          aria-current={currentScreen === 'ticket-vending' ? 'page' : undefined}
          onClick={() => onNavigate('ticket-vending')}
          className={`px-2.5 py-1 text-xs rounded whitespace-nowrap cursor-pointer font-mplus font-black ${
            currentScreen === 'ticket-vending' ? 'bg-[#ffe100] text-[#0e0e0e]' : 'text-[#cec6aa]'
          }`}
        >
          食券購入
        </button>
        <button
          type="button"
          aria-current={currentScreen === 'leaderboard' ? 'page' : undefined}
          onClick={() => onNavigate('leaderboard')}
          className={`px-2.5 py-1 text-xs rounded whitespace-nowrap cursor-pointer font-mplus font-black ${
            currentScreen === 'leaderboard' ? 'bg-[#ffe100] text-[#0e0e0e]' : 'text-[#cec6aa]'
          }`}
        >
          完飲番付
        </button>
        <button
          type="button"
          aria-current={currentScreen === 'regular-card' ? 'page' : undefined}
          onClick={() => onNavigate('regular-card')}
          className={`px-2.5 py-1 text-xs rounded whitespace-nowrap cursor-pointer font-mplus font-black ${
            currentScreen === 'regular-card' ? 'bg-[#ffe100] text-[#0e0e0e]' : 'text-[#cec6aa]'
          }`}
        >
          常連カード
        </button>
      </nav>
    </header>
  );
};
