# デザインレビュー改善パック A・B（配色・レイアウト・タイポグラフィ・操作感）

## 依頼
> デザインをレビュー回して
> 両方まとめて直して

## やったこと
2026-12-23 のデザインレビューで見つかった改善点（パック A・B）を、ブランチ `polish/design-review`（`origin/main` から作成）にまとめて反映した。

- **食券の色分けとペナルティ選択色の直感化**（`src/types/game.ts`, `src/data/shop.ts`, `src/components/TicketVending.tsx`, `src/components/TypingBattle.tsx`）
  - 小ラーメン（`青札・入門`）のトーンを `blue`（`#2563eb`）に直し、青札・黄札・赤札がひと目で分かるようにした
  - 退店ペナルティの選択色を厳しさに応じた段階色に変更し、「なし」が真っ赤な警告色になっていた違和感を解消
- **ラーメン写真の見せ方とファーストビュー改善**（`src/components/TicketVending.tsx`, `src/components/Header.tsx`, `src/App.tsx`）
  - ラーメン写真枠を元画像と同じ `aspect-[1200/655]` にし、写真に被っていた「店主の目線」バーを写真の下へ分離
  - 固定ヘッダーの上部帯を黒基調＋黄文字に変更して黄色の飽和を抑え、メインバーも `h-20` → `h-16` へスリム化（`main` 上部余白を `pt-44 lg:pt-32` → `pt-36 lg:pt-28` へ調整）
  - 開始バーの黄枠を控えめにし、「着席して修行開始」ボタンが唯一の大きな黄色い面として際立つよう整理
  - 右列の下にあった「コール用語集」を 2 カラム下の全幅 3 列グリッドへ移動し、左右カラムの高さを揃えた
- **読みやすさ・タイピング感・コントラスト・アクセシビリティ改善**（`src/components/TypingBattle.tsx`, `src/components/RuleIntro.tsx`, `src/components/NationalBoard.tsx`, `src/components/RegularCard.tsx`, `src/components/Leaderboard.tsx`, `src/components/Header.tsx`, `src/components/Footer.tsx`, `src/components/Logo.tsx`, `src/index.css`, `index.html`）
  - 12〜14px で潰れていた Dela Gothic One（条件値・判定テキスト・モバイルタブ・入力欄・結果ボタン）を `M PLUS 1p` 太字へ統一
  - コントラスト不足だった 3 箇所を改善（プレイ中の入力済みかな `#4c4732` → `#7c765a`、全国番付の `YOU` バッジを `PlayerAvatar` と同じ `#ffb3ae` / `#3a0a0a` に統一、未解除トロフィーの `opacity-40` を廃止して説明文を読みやすく調整）
  - プレイ中のローマ字現在キーの横ガタつきを `-mx-[2px] px-[2px]` で解消し、かな行をスペース区切り表示にして視認性を向上。ミニラーメン進捗リングの暗さを緩和し、結果画面の紙吹雪を左右端から飛ばすようにして中央の文字が隠れにくくした（`disableForReducedMotion: true` 指定）
  - `html` に `scrollbar-gutter: stable` を追加してポップアップ開閉時の横ズレを解消。`prefers-reduced-motion: reduce` の対象を拡充し、ヘッダーの常時点滅（`animate-pulse`）やホバー跳ね（`animate-bounce`）を削除
  - ポップアップ表示中の背面 `inert`、食券カードとロゴの `<button>` 化、`aria-current` / `aria-pressed` / `role="alert"` / `aria-live` / Fullscreen API 安全化、ナビ表記「食券購入」への統一、Google Fonts 未使用ウェイト削除を実施
- `docs/design-review.md` に 2026-12-23 の対応記録を追記

## 確かめたこと
- `npm.cmd run lint`（`tsc --noEmit`）および `npx.cmd tsc --noEmit --strict`：エラーなし
- `npx.cmd --prefix worker tsc --noEmit -p worker/tsconfig.json`：エラーなし
- `npm.cmd run build`（`vite build`）：ビルド成功
- Node.js v24 で `tests/engine.test.ts` と `tests/replay.test.ts` の全 36 ケースを実行し、全件通過

## できなかったこと・残り
- この環境に `bun` と Playwright が入っていないため、`bun run test` 本体と PC（幅 1280px）／スマホ（幅 390px）の実画面スクリーンショット確認は未実施
- 先に作業したパック 3（`chore/ci-docs-cleanup`）はローカルにコミット済み（`a79f79b`）で、本ブランチとは独立している
