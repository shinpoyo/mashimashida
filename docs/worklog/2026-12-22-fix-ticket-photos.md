# 小ラーメン・全マシマシの食券写真を差し替え

## 依頼
> 画像を直したい、小と全マシマシを選んだとき、画像がつぶれたようになっている。

## やったこと
- 原因を調べたところ、`src/assets/images/tickets/easy.jpg`（小ラーメン）と `hard.jpg`（全マシマシ）は、元写真（`assets-src/ramen_original.jpg`）のヤサイ部分を縦に 0.72 倍／1.45 倍に伸縮して作っていたため、ヤサイや背景の照明が上下につぶれたり伸びたりして歪んでいた
- 元写真の背景・丼・トレイ・照明を保ったまま、盛りだけを変えた自然な写真を AI 画像編集で作成し、`normal.jpg` と同じ 1200×655 に揃えて差し替えた
  - `src/assets/images/tickets/easy.jpg`（小ラーメン：ヤサイ・ニンニク・アブラ控えめ、元ファイル `assets-src/ramen_easy.jpg`）
  - `src/assets/images/tickets/hard.jpg`（全マシマシ：ヤサイ・ニンニク・アブラ・豚を増量、元ファイル `assets-src/ramen_hard.jpg`）
- `src/components/JiroArt.tsx` のコメントと `docs/image-variants.md` の説明を現在の状態に合わせて更新した

## 確かめたこと
- 差し替え後の `easy.jpg` と `hard.jpg` の画像を目視で確認し、歪みがないこと・サイズが `normal.jpg` と同じ 1200×655 であることを確認した
- `npm.cmd run lint`（`tsc --noEmit`）がエラーなしで通ることを確認した
- `npm.cmd run build`（`vite build`）が成功し、差し替えた画像（`easy`: 約 98KB、`hard`: 約 104KB）が正しく書き出されることを確認した

## できなかったこと・残り
- この環境に `bun` が入っていないため、`bun run test`（`bun test tests/`）は実行していない
- Playwright を使った PC（幅 1280px）／スマホ（幅 390px）の実画面確認は未実施
- ブランチ `fix/ticket-photos` 上で変更を反映済み（コミット・PR 作成は確認後に実施）
