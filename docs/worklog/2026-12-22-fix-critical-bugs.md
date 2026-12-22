# 最優先バグ修正パック（ローマ字判定・非同期暴走・API 500・NG ワード・統計・IME）

## 依頼
> 全体をレビュー回してほしい
> まず1

## やったこと
全体レビューの「1. 最優先バグ修正パック」をブランチ `fix/critical-bugs` で修正した。

- **ローマ字判定のバグ修正**（`src/engine/romaji.ts`）
  - 「ん」を `n` で保留中に誤キーを押したとき、ミス扱いなのに `pos` / `buf` が進んでしまう不具合をロールバックで修正
  - 空文字・複数文字入力を弾き、`MultiTyper` で完了後に追加打鍵すると未完了へ巻き戻る不具合も修正
- **カウントダウン後の通信待ち暴走・タイミング不具合の修正**（`src/components/TypingBattle.tsx`）
  - ギブアップ時・アンマウント時に `runId` を進めて進行中の `Promise.race` とタイマーを無効化し、結果画面上書きやバックグラウンド暴走を防止
  - 完走直後（`serve` 中）やカウントダウン中の誤ギブアップを防止（プレイ中のみ有効化）、一時休戦中の計測ズレ・タイムスタンプ単調性・`.toLowerCase()` 後の文字長チェックを補強
  - `submitScore` 完了時に親へ通知し、全国完飲番付（`NationalBoard`）の `refreshKey` を更新するよう接続（`src/App.tsx`, `src/components/Leaderboard.tsx`, `src/components/NationalBoard.tsx`）
- **ライブ表示スコアと確定スコアの ±1〜2 点ズレ解消**（`src/engine/scoring.ts`, `src/engine/replay.ts`, `src/components/TypingBattle.tsx`）
  - 残りミリ秒の整数演算 `lotScoreMs` を導入し、ライブ HUD とリプレイ検証の計算を完全一致させた
- **API 500 エラー修正と NG ワード誤検知・すり抜け対策**（`src/engine/replay.ts`, `worker/src/index.ts`, `worker/src/ngwords.ts`）
  - `replayGame()` に `lot` のオブジェクト検証を追加し、`lots: [null]` 等で 500 にならず `ReplayError`（400）を返すよう修正
  - `worker/src/index.ts` のペナルティ検証を `Object.hasOwn(PENALTY_BY_ID, penalty)` にして `toString` 等のプロトタイプ名通過による 500 を防止
  - `.com` / `.net` / `.jp` / `line.me` をドット維持のまま判定し、`Taro_JP`・`welcome`・`combo`・`neta` や `grape`・`unisex`・`skys` の誤検知を解消。ソフトハイフンや点字空白等の不可視文字除去も強化
- **保存データ破損クラッシュ防止・統計バグ・IME 変換・キー横取り修正**（`src/App.tsx`, `src/main.tsx`, `src/types/game.ts`, `src/utils/ranking.ts`, `src/components/RegularCard.tsx`, `src/components/TicketVending.tsx`, `src/components/RuleIntro.tsx`）
  - `localStorage` の設定・戦績の型検証を強化し、`src/main.tsx` に `ErrorBoundary`（再読み込み・データ初期化導線）を追加
  - `UserStats` に通算回数 `totalGames` / `accuracyGames` を追加し、21 戦目以降に撃沈率が 100% を超える不具合やギブアップでの `maxWpm` 水増し、常連カード履歴の誤ラベルを修正
  - 名前入力の日本語 IME 変換確定 `Enter` で編集が強制終了する不具合と絵文字分断を修正
  - グローバル `keydown` がフォーカス中のボタン等の `Enter` / `Space` を横取りしないよう修正
  - `localStorage` 無効環境でも番付オプトアウトと `playerId` が保たれるようインメモリフォールバックを追加し、API 500 時に番付エラーとして表示するよう修正
- **回帰テストを追加**（`tests/engine.test.ts`, `tests/replay.test.ts`）

## 確かめたこと
- `npm.cmd run lint`（`tsc --noEmit`）：エラーなし
- `npx.cmd --prefix worker tsc --noEmit -p worker/tsconfig.json`：エラーなし
- `npm.cmd run build`（`vite build`）：ビルド成功
- Node.js v24（`--experimental-transform-types`）で `tests/engine.test.ts` と `tests/replay.test.ts` の全 36 ケースを実行し、全件通過

## できなかったこと・残り
- この環境に `bun` が入っていないため、`bun run test` そのものでの実行は未実施（代わりに Node.js v24 で同一テストファイル全 36 件を検証済み。PR 作成後の GitHub Actions `ci.yml` で `bun test` が実行される）
- Playwright による PC（幅 1280px）／スマホ（幅 390px）の画面確認は未実施
- レビューのパック 2（Worker／セキュリティ強化）およびパック 3（CI・ドキュメント・不要アセット整理）は未着手
