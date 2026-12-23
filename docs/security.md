# セキュリティチェック

- 実施日：2026-10-11（独自ドメイン shinpoyo.com 移行直後）
- 対象：shinpoyo.com（DNS・ドメイン登録情報・HTTPS）、mashimashida / shinpoyo.github.io の公開内容・コード・依存ライブラリ・GitHub Actions
- 位置づけ：開発者による自主点検。外部の脆弱性診断ではありません

## 結論

**重大な問題はなし。** 静的サイトで、ログイン・サーバー・個人情報の送信がないため、攻撃される面がもともと小さい構成です。
ドメインまわりで「やっておくと安心」な設定がいくつかあります（[おすすめ設定](#おすすめ設定ユーザー作業)）。

## 確認して問題なしとしたもの

| 分類 | 確認内容 | 結果 |
|---|---|---|
| HTTPS | `http://` → `https://` への転送（ユーザーがブラウザで確認） | ✅ |
| 転送 | `www.shinpoyo.com` → `shinpoyo.com`、`shinpoyo.github.io/*` → `shinpoyo.com/*`（301） | ✅ |
| ドメイン乗っ取り対策 | GitHub のアカウント単位でドメインの所有確認済み（TXT）。他人が shinpoyo.com を自分の Pages に設定できない | ✅ |
| サブドメイン乗っ取り | ワイルドカード（`*.shinpoyo.com`）のレコードなし。使っていないサブドメインは存在しない | ✅ |
| ドメイン移管ロック | `client transfer prohibited`（勝手に他社へ移管されない） | ✅ |
| 登録者情報の公開 | 氏名・住所・電話・メールは `DATA REDACTED`（非公開）。**国（JP）と都道府県は公開**される（Cloudflare の仕様で、隠す設定はない） | ✅（都道府県のみ公開） |
| Cloudflare / GitHub | DNS は「DNS only」。Cloudflare アカウントは2要素認証を設定済み | ✅ |
| 機密情報 | 両リポジトリの全ファイル・履歴に API キー・パスワード・秘密鍵なし | ✅ |
| 個人情報 | コミットの作成者メールは noreply のみ。プレイ記録・名前・アイコン画像は端末の localStorage のみで外部送信なし（広告を有効にすると Google への外部送信あり。プライバシーポリシーで開示） | ✅ |
| 依存ライブラリ | `bun audit`：既知の脆弱性 0 件（114 パッケージ） | ✅ |
| XSS | ユーザーが入力する名前は React が自動でエスケープ。`dangerouslySetInnerHTML` は丼の SVG（内部の数値だけで生成）の 1 か所のみで、外部入力は入らない。`eval` 等なし | ✅ |
| 外部リンク | X 共有は `noopener` 付きで開き、本文・URL は `encodeURIComponent` 済み | ✅ |
| GitHub Actions | デプロイ用は必要な権限（`pages: write` / `id-token: write`）のみ。CI は権限指定がなかったため `contents: read` を明示（今回修正） | ✅（修正） |

## 仕様上できないこと（許容）

- **HSTS（ブラウザに https を記憶させるヘッダー）**：GitHub Pages の独自ドメインでは送られず、こちらで設定もできない。初回だけ `http://` で接続される可能性があるが、ログインや入力の送信がないサイトなので実害は小さい。どうしても付けたい場合は Cloudflare のプロキシ（オレンジの雲）を使う方法があるが、GitHub の証明書更新と干渉しやすいので現状は見送り
- **CSP などのセキュリティヘッダー**：GitHub Pages ではヘッダーを付けられない。`<meta>` で CSP を入れることはできるが、外部入力を表示しない構成のため効果が小さく、フォント等の読み込みを壊すリスクの方が大きいので見送り

## おすすめ設定（ユーザー作業）

shinpoyo.com ではメールを使っていないため、**他人が「@shinpoyo.com」を名乗ってなりすましメールを送れないようにする**設定が一番効果的です。Cloudflare → shinpoyo.com → DNS → Records → Add record（いずれも Proxy の欄は出ない）：

| Type | Name | 値 | 意味 |
|---|---|---|---|
| TXT | `@` | `v=spf1 -all` | このドメインからメールを送るサーバーはない |
| TXT | `_dmarc` | `v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s` | なりすましメールは受信側で拒否してもらう |
| MX | `@` | Mail server `.`、Priority `0` | メールを受け取らない（Null MX）。入力できなければ省略可 |
| CAA | `@` | Tag `Only allow specific hostnames`（issue）、CA domain name `letsencrypt.org` | 証明書を発行できる会社を GitHub が使う Let's Encrypt に限定 |

> Cloudflare の DNS 画面に「Email security」の案内（Configure SPF / DMARC）が出ていれば、そこからでも同じ設定ができます。

そのほか：

- **DNSSEC**：Cloudflare → shinpoyo.com → DNS → Settings → **Enable DNSSEC**。Cloudflare Registrar ならボタン1つで完了（DNS の偽装対策）
- **GitHub の2要素認証**：GitHub → Settings → Password and authentication で有効になっているか確認（リポジトリ・Pages・ドメイン確認の要）
- **Cloudflare のリカバリーコード**：2要素認証の設定時に表示されたものを安全な場所に保管
- **ドメインの自動更新**：Cloudflare → Domain Registration → Manage Domains → shinpoyo.com → Auto renew がオン（期限 2027-10-11。切れると第三者に取られる恐れ）

## 追記：番付に登録する名前（2026-12-23）

全国完飲番付の名前は、だれでも登録でき、全員に見える。名前のチェックを作り直したときに、次の点を確かめた（チェックの中身は [ranking.md](ranking.md#名前のチェック)）。

| 心配なこと | 備え |
|---|---|
| 画面を通さずに、いやな名前を直接送られる | サーバーで必ず調べ直して断る |
| 伏せ字・見えない文字・形の似た字ですり抜けられる | 文字の形をそろえてから調べる |
| 運営になりすまされる | 「運営」「公式」「admin」などを断る。似た字（аdmin の а がロシア文字など）を使っても同じ |
| 連絡先の交換や、よそのサイトへの誘いに使われる | URL・メール・電話番号・LINE などの ID を断る |
| 文字の向きを変える文字や重ねた飾りで、番付の表示をくずされる | 見えない文字は取り除く。飾りが3つ以上重なる名前は断る |
| とても長い名前や意地の悪い名前で、サーバーを重くされる | 先頭の256文字だけを見る。いちばん重い名前でも約0.2ミリ秒（手元の計測） |
| 隠した名前が、見た人のブラウザに残る | 番付の応答が残る時間を15秒にそろえた（キャッシュから返したときだけ4時間になっていた） |
| 名前に HTML や SQL を入れられる | 画面は React が、データベースは値の割り当て（`bind`）が防ぐ（前からの備え） |

## 追記：連投の制限と、開発用の道具（2026-12-23）

番付サーバーと開発用の道具を点検し、次の点を直した。

| 心配なこと | 備え |
|---|---|
| IP アドレスを変えたり、同時に送ったりして、連投の制限をすり抜けられる | IPv6 は前半（/64）でまとめて数える。数えるのと比べるのを1つの SQL で済ませる |
| 断られる送信を続けて、データベースの書き込み枠を使い切られる | 上限に達したら、データベースに何も書かない |
| 作品の「遊ばれた回数」を水増しされる | 1つの回線から、1作品につき1日1回だけ数える（IPv6 も同じ）。`http://localhost` のページからの送信は受け付けない |
| 管理用の合言葉を、あてずっぽうで破られる | 1つの回線から20回まちがえたら、10分止める |
| 大きさを隠した巨大な送信で、サーバーを重くされる | 64KB を超えたところで読むのをやめて断る |
| 開発中に、同じ Wi-Fi の人に PC を操作される（Vite の弱点 [CVE-2026-140097](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)） | Vite を直った版（8.3.8）に上げ、`bun run dev` はこの PC からだけ開けるようにした。公開中のサイトには、もともと影響なし |

それでも残ること：たくさんの回線を使った攻撃や、人間らしく打つ自動入力は、完全には防げない。不自然な記録は管理用 API で隠す。

おすすめ設定（ユーザー作業）：

- **Cloudflare → shinpoyo.com → SSL/TLS → Edge Certificates → Always Use HTTPS** をオン（API が暗号化なしの http でも答えるため）
- **GitHub → 各リポジトリの Settings → Advanced Security** で、Dependabot alerts・Secret scanning・Push protection をオン（弱点や鍵の漏れを知らせてくれる。公開リポジトリは無料）
