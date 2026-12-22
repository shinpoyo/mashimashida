# Worker／セキュリティ強化パック（/v1/plays・レート制限・管理 API・D1 インデックス）

## 依頼
> 2お願い

## やったこと
全体レビューの「2. Worker／セキュリティ強化パック」をブランチ `fix/worker-security`（`fix/critical-bugs` から分岐）に実装した。`shinpoyo.com` 側の作品カウンター（`/v1/plays`）の後方互換性を保ったまま強化している。

- **`/v1/plays` の保護強化**（`worker/src/index.ts`, `worker/wrangler.toml`）
  - `GET /v1/plays` の `days` を整数化（`Math.trunc`）し、小数パラメータによるキャッシュ迂回を防止。キャッシュキーに JST 日付を含め、クエリに `LIMIT 200` を追加
  - `POST /v1/plays` は `sendBeacon`（`text/plain`）の互換を保ちつつ、任意の環境変数 `ALLOWED_GAMES` が設定されている場合は許可リスト照合にも対応
- **レート制限・CORS・管理 API・DoS 対策**（`worker/src/index.ts`, `src/engine/replay.ts`）
  - `rateLimit()` を単一 SQL のアトミックな `UPSERT ... RETURNING count` に変更し、同時送信での競合すり抜けを解消
  - `POST /v1/session`・`POST /v1/scores`・`POST /v1/admin/hide` に `Content-Type: application/json` 検証を追加し、他サイトからの単純リクエストによる枠消費を防止
  - `localhost` CORS 許可を `ALLOW_LOCALHOST === "true"` 時（ローカル開発）のみに限定（`docs/ranking.md` の `.dev.vars` 例も更新）。`/v1/admin/*` からは CORS 許可を除去
  - 管理 API（`requireAdmin`）に IP レート制限・厳格な `Bearer ` 形式チェック・SHA-256 ハッシュ同士の定数時間比較（トークン長漏洩防止）を追加。`adminHide` は範囲検索で主キーインデックスを使うようにし、更新時にランキングキャッシュを即座に破棄。`adminRecent` に任意の `before` / `mode` 絞り込みを追加
  - `readJson()` をストリーム読み取りによる実バイト数上限（64KB）に変更し、`replayGame()` にも 1 ロット打鍵上限と総ミス上限（500回）を追加して CPU／メモリ枯渇攻撃を防御
  - IPv6 アドレスを `/64` プレフィックスへ正規化する `normalizeIp()` を追加し、同一ネットワーク内のアドレス変更による制限回避を防止。`IP_SALT` 未設定時は警告ログを出力（既存稼働を止めない安全設計）
  - `implausible()` で 1 ロット即退店時の通信遅延による `'wall'` 誤検知を解消しつつ、複数ロット間の待機時間と少数打鍵の異常高速度を検査するよう改善。`playerId` も厳密な UUID 形式に統一
  - 共通レスポンスヘッダーに `x-content-type-options: nosniff`・`referrer-policy: no-referrer` を追加
- **D1 インデックス追加とクエリ最適化**（`worker/migrations/0003_indexes.sql`, `worker/src/index.ts`）
  - `scores`・`rate`・`plays` 向けの複合インデックスを追加するマイグレーション `0003_indexes.sql` を作成
  - `positionsOf()` を 8 往復の直列全表集約から、`COUNT(DISTINCT ...)` + `DB.batch()` の 2 往復へ最適化
  - `rankings()` に決定的なタイブレーク（`s.id ASC`, `x.player_hash ASC`）と期間バケット付きキャッシュキー、`cache-control: public, max-age=0, s-maxage=15` を適用
  - `scheduled()` の期限切れセッション削除を 24 時間 → 2 時間へ短縮
- **テストを追加**（`tests/replay.test.ts`）

## 確かめたこと
- `npm.cmd run lint`（`tsc --noEmit`）および `npx.cmd tsc --noEmit --strict`：エラーなし
- `npx.cmd --prefix worker tsc --noEmit -p worker/tsconfig.json`：エラーなし
- `npm.cmd run build`（`vite build`）：ビルド成功
- Node.js v24（`--experimental-transform-types`）で `tests/engine.test.ts` と `tests/replay.test.ts` の全 38 ケース（Worker API の HTTP 検証含む）を実行し、全件通過

## できなかったこと・残り
- 本番 Cloudflare 環境へのデプロイ・実 D1 でのマイグレーション適用確認（`main` マージ後の `deploy-worker.yml` で実行される）
- `bun` 未導入のため `bun test` 本体の実行および Playwright 画面確認は未実施
- スコア計算のガイド長基準化（既存ランキングの点数体系が変わる仕様変更）は今回見送り
- レビューのパック 3（CI・ドキュメント・不要アセット整理）は未着手
