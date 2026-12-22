import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-[#131313] text-[#e5e2e1] flex items-center justify-center p-6 font-mplus">
        <div className="max-w-md w-full bg-[#1c1b1b] border-2 border-[#ffe100] rounded-2xl p-6 text-center">
          <h1 className="font-dela text-xl text-[#ffe100] mb-2">画面を表示できませんでした</h1>
          <p className="text-xs text-[#cec6aa] font-bold mb-5 leading-relaxed">
            再読み込みしても直らないときは、この端末の保存データを初期化してみてください。
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => location.reload()}
              className="py-2.5 px-4 bg-[#ffe100] text-[#0e0e0e] font-dela text-sm rounded-xl cursor-pointer"
            >
              再読み込み
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('mashimashida_stats_v2');
                  localStorage.removeItem('mashimashida_settings_v1');
                } catch { /* ignore */ }
                location.reload();
              }}
              className="py-2.5 px-4 bg-[#2a2a2a] text-[#ffb3ae] font-dela text-xs rounded-xl cursor-pointer"
            >
              保存データを初期化して再読み込み
            </button>
          </div>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
