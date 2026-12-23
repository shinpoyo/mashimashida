# 全国完飲番付（オンラインランキング）

2026-10-12 導入。方針（ユーザー決定）：

- サーバー：**Cloudflare Workers + D1**（`api.shinpoyo.com`）
- 不正対策：**サーバーで採点をやり直す**
- 期間：**日間・週間・月間・歴代**（日本時間で区切る。週は月曜はじまり）
- 名前：**常連カードの名前＋絵文字アイコン**、1人1行（期間内の自己ベスト）、NG ワード制限、運営が後から非表示にできる

## しくみ

```
ブラウザ（マシマシ打）                       api.shinpoyo.com（worker/）              D1
  食券を選んで開始 ── POST /v1/session ──▶ シードを発行（1回使い切り）──────────▶ sessions
  シードから出題を作って遊ぶ
  （打鍵ごとに キー と 時刻 を記録）
  終了 ── POST /v1/scores（打鍵の記録）──▶ 同じシードで出題を再現
                                             記録を再生して判定・採点をやり直す
                                             人の操作として自然か検査
                                             通れば登録 ─────────────────────────▶ players / scores
  完飲番付 ── GET /v1/rankings ──────────▶ 期間内の自己ベスト上位50人
```

- 出題（`src/engine/calls.ts`）・ローマ字判定（`romaji.ts`）・採点（`scoring.ts`・`replay.ts`）は、ブラウザとサーバーで**同じコード**を使う。ブラウザの結果画面の点数も、打鍵の記録を `replayGame()` で再生して確定しているので、サーバーの点数と必ず一致する
- 点数だけを書き換えた送信は通らない（サーバーは点数を受け取らず、記録から計算する）
- 通信できないときは、いつもどおり遊べる（その回は番付に載らない）

## 不正対策

| 対策 | 内容 |
|---|---|
| サーバーで採点し直す | シードから出題を再現し、打鍵の記録を再生して点数を計算。記録が出題と合わない・時刻が逆戻りする・持ち時間を過ぎた打鍵がある、などは不正として登録しない |
| 1回使い切り | 1つのシードで登録できるのは1回だけ。発行から30分を過ぎたら無効 |
| 実時間の検査 | シード発行から送信までの実時間が、記録上のプレイ時間より短ければ不正（記録の捏造） |
| 人間らしさの検査 | 平均 16 打鍵/秒を超える、30ms 未満の間隔が3割を超える、各ロットの最初の1打が 0.12 秒未満のことが半分を超える、のいずれかで登録しない |
| 連投の制限 | 1つの回線ごとに、開始 60回・登録 30回 / 10分まで。同時に送っても同じ。回線は IP アドレスのハッシュで見分け、IPv6 は前半（/64）が同じなら同じ回線とみなす |
| 管理用 API のあてずっぽう | 1つの回線から合言葉を20回まちがえると、10分止まる。正しい合言葉は何回でも使える |
| 名前 | 見えない文字を除いて16文字まで。いやな言葉・URL や連絡先・運営のふりなどは登録しない（[名前のチェック](#名前のチェック)） |
| 運営による非表示 | 問題のある名前・記録は、管理用 API でプレイヤーごと番付から隠せる |

> 完全な不正防止は不可能（人間らしく打つ自動入力プログラムまでは見分けられない）。上位に不自然な記録があれば、管理用 API で隠す運用にする。

## 名前のチェック

ゲームの画面とサーバーで、同じもの（`src/engine/playerName.ts`）を使う。

| 場所 | 使えない名前のとき |
|---|---|
| 常連カードで名前を変えたとき | 理由を出し、前の名前のままにする |
| 端末に保存した名前を読むとき | 「名無しの常連客」に戻す |
| 番付に登録するとき（サーバー） | 登録しない。画面を通さずに送っても同じ |
| 番付を出すとき（サーバー） | 「名無しの常連客」と出す（順位と点数はそのまま）。前に登録された名前にも効く |

止めるもの：

- **いやな言葉**：下品な言葉・暴言・差別語など。日本語・英語・ローマ字と、韓国語・中国語の代表的なもの
- **ごまかし**：すき間（う ん こ）、のばし、くり返し、伏せ字（ち○こ）、数字や記号の置きかえ（sh1t）、形の似た字（工口）、見えない文字のはさみこみ
- **URL・メール・電話番号、LINE などの ID**
- **運営・公式のふり**（運営・公式・管理人・admin など）
- **確かめられない文字**：ロシア語・タイ語・アラビア語などの文字が3つ以上続く名前、飾りを重ねて枠からはみ出す名前

止めていないもの：「バカ」「ハゲ」「クソゲー」くらいの軽い言葉、国の名前、実在の人の名前（ヒトラーなど一部をのぞく）。

### 言葉を足す・外す

`src/engine/playerNameWords.ts` の表を直す（書き方はファイルの先頭）。`main` に入ると、ゲームとサーバーの両方に効く。

- すり抜けた言葉 → `NG_WORDS` に足す
- ふつうの名前まで止まった → その言葉を `OK_WORDS` に足す

> 完全ではない。新しい言い回しや、文脈でいやな意味になる名前はすり抜ける。急いで消したい名前は、[管理用 API](#管理問題のある名前記録を隠す) で隠す。

## 記録するデータ

| テーブル | 内容 |
|---|---|
| `sessions` | シード、食券、ペナルティ、IP アドレスのハッシュ、発行時刻、使用済みか（1日で削除） |
| `players` | プレイヤー ID の SHA-256（生の ID は保存しない）、名前、アイコンの種類、非表示フラグ |
| `scores` | 食券、ペナルティ、点数、称号、打鍵/秒、正確率、日時（日・週・月の区切り） |
| `rate` | 連投制限のカウンター（期限切れは毎日削除） |

打鍵の記録そのものは検証に使うだけで保存しない。プレイヤー ID はブラウザの localStorage にあるランダムな値で、番付には SHA-256 の先頭12文字（`ph`）だけを出す（自分の行の強調に使う）。

## 設定手順（初回だけ・ユーザー作業）

### 1. Cloudflare の API トークンを作る

1. Cloudflare のダッシュボード → 右上のアイコン → **My Profile** → **API Tokens** → **Create Token**
2. テンプレート **「Edit Cloudflare Workers」** の **Use template**
3. **Permissions** に次の2行を **+ Add more** で追加
   - `Account` ・ `D1` ・ `Edit`
   - `Zone` ・ `DNS` ・ `Edit`
4. **Account Resources**：自分のアカウント、**Zone Resources**：`Specific zone` ・ `shinpoyo.com`
5. **Continue to summary** → **Create Token** → 表示されたトークンをコピー（一度しか表示されない）
6. **アカウント ID**：ダッシュボードの **Workers & Pages** を開くと右側に「Account ID」がある → コピー

### 2. GitHub に登録する

mashimashida リポジトリの **Settings → Secrets and variables → Actions**

- **Secrets**（New repository secret）
  - `CLOUDFLARE_API_TOKEN`：1 のトークン
  - `CLOUDFLARE_ACCOUNT_ID`：1 のアカウント ID
  - `RANKING_ADMIN_TOKEN`：管理用の合言葉（長いランダムな文字列。パスワード生成機能などで32文字以上）
  - `RANKING_IP_SALT`：IP をハッシュにするときの塩（別の長いランダムな文字列）
- **Variables**（New repository variable）
  - `RANKING_API`：`https://api.shinpoyo.com`

### 3. デプロイ

1. Actions →「**Deploy ranking API**」→ **Run workflow**（main）
   - D1 データベースの作成、テーブルの作成、Worker のデプロイ、`api.shinpoyo.com` の設定まで自動で行う
2. 成功したら Actions →「**Deploy to GitHub Pages**」→ **Run workflow**（main）
   - `RANKING_API` が入ったビルドになり、全国完飲番付が表示される

以降は、`worker/` やゲームの判定・採点のコードを変えて main に入れると、API も自動で更新される。

## 管理（問題のある名前・記録を隠す）

```bash
TOKEN='（RANKING_ADMIN_TOKEN の値）'

# 最近の登録 100件（ph はプレイヤーの記号）
curl -s -H "authorization: Bearer $TOKEN" https://api.shinpoyo.com/v1/admin/recent

# そのプレイヤーを番付から隠す（"hidden": false で戻す）
curl -s -X POST -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"ph":"0123456789ab"}' https://api.shinpoyo.com/v1/admin/hide
```

Claude に「全国番付の○○という名前を消して」と頼む場合は、合言葉をチャットに書かず、上のコマンドを自分で実行するか、Claude が用意した手順に従う。

## 開発

```bash
cd worker
bun install
bunx wrangler d1 migrations apply mashimashi-ranking --local   # ローカルの D1 にテーブルを作る
printf 'ADMIN_TOKEN=test\nIP_SALT=test\nALLOW_LOCALHOST=true\n' > .dev.vars
bunx wrangler dev --local --port 8787                           # http://localhost:8787

# 別のターミナルで、ローカル API を使うゲームを起動
cd .. && VITE_RANKING_API=http://localhost:8787 bun run dev
```

- テスト：`bun test tests/`（出題の再現・採点の再生・不正検査・期間の区切り・名前チェック・連投の制限）
- `worker/wrangler.toml` の `database_id` はデプロイ時にワークフローが埋める（リポジトリには入れない）

## おまけ：shinpoyo.com の作品カウンター

同じ Worker に、shinpoyo.com の作品一覧を並べ替えるためのカウンターがある（2026-11-22）。

- `POST /v1/plays`：「遊ぶ」が押されたときにサイトから `navigator.sendBeacon` で送られる。1日・1作品・1人につき1回
- `GET /v1/plays?days=30`：直近30日の作品ごとの回数。shinpoyo.github.io の GitHub Actions が毎日読んで、作品一覧の並びを決める
- `GET /v1/admin/plays`：直近90日の、作品ごと・日ごとの回数と、日ごとの遊んだ人の数（管理用の合言葉が要る）

### 遊ばれた回数を見る（自分用のページ）

**https://api.shinpoyo.com/admin/plays** を開くと、遊ばれた回数をグラフと一覧で見られる（2026-12-23。スマホでも見られる）。

- 初めて開いたときに、管理用の合言葉（`RANKING_ADMIN_TOKEN` の値）を入れる。「この端末で覚えておく」にしておけば、次からは入れなくてよい（合言葉はその端末の中にだけ残る。「この端末から合言葉を消す」で消せる）
- 7日・30日・90日を切り替えられる。作品を押すと、その作品の日ごとの回数が出る
- ページそのものには数が入っていない。合言葉なしでは、だれが開いても数は見えない
- 作品名と画像は、サイトが書き出す https://shinpoyo.com/works.json から読む（読めないときは id のまま出す）
- ページのファイルは `worker/src/adminPage.ts`。合言葉はチャットに書かない（Claude に頼むときも、ページは自分で開く）
