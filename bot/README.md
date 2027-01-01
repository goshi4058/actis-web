# ACTIS Discord bot

ACTIS の Discord bot（常駐）。今できること:

- **アップデートのお知らせ**: `main` に `.github/update-notes/vX.Y.Z.md` が入ると、bot の名前でお知らせチャンネルに送る（GitHub Actions から。bot が止まっていても送れる）
- **状態表示**: メンバー一覧に「🚆 ACTIS Web v0.2.2.1」のように最新の番号を出す（30分ごとに更新）
- **`/actis サイト`**（`/actis site`）: サイトへのリンク
- **`/actis 最新情報`**（`/actis latest`）: 最新のお知らせを本人だけに表示
- **`/招待リンク`**（`/invite`）: bot の名前でサーバーの招待リンクを作る（開いた人には「ACTIS から招待されました」と出る）。サーバー管理の権限がある人だけ。期限・回数・最初に開くチャンネルを選べる。bot に「招待を作成」権限が必要

お知らせの文面（タイトル・リンク・フッター・ロールメンション・深夜のサイレント）は `src/lib/updateNote.js` にまとめてあり、Actions の送信と bot のコマンドで同じものを使う。

## しくみ

```
main に push ──▶ GitHub Actions ──▶ bot/scripts/announce.js ──(bot トークンで REST)──▶ お知らせチャンネル
                                                                    （未設定なら Webhook で送る）
常駐プロセス（src/index.js）◀──Gateway──▶ Discord   … コマンド・ボタン・状態表示
```

## 機能を足すとき

- コマンド: `src/commands/` にファイルを1つ置く（`actis.js` が見本）。置いたら `npm run deploy-commands`
- ボタン・セレクト: `customId` を `"コマンド名:引数"` にすると、そのコマンドの `handleComponent(interaction, args)` に届く
- イベント（メンバー参加・メッセージなど）: `src/events/` にファイルを1つ置く。必要な Intent を `src/index.js` に足す（`GuildMembers`・`MessageContent` は Developer Portal の Bot → Privileged Gateway Intents でも有効にする）

## 初回の準備

### 1. Discord でアプリを作る
1. https://discord.com/developers/applications → New Application（名前: ACTIS など）
2. General Information の **Application ID** を控える
3. Bot → Reset Token で **トークン** を控える（他人に見せない）。Public Bot はオフでよい
4. OAuth2 → URL Generator で scopes に `bot` と `applications.commands`、権限に
   View Channels・Send Messages・Embed Links・Create Invite・**Mention @everyone, @here, and All Roles**（通知ロールがメンション不可の設定でも鳴らすため）を選び、出た URL でサーバーに招待
   - お知らせチャンネルがアナウンスチャンネルで、フォロー先にも公開したいなら Manage Messages も
5. お知らせチャンネルのチャンネル ID を控える（開発者モード → 右クリック → ID をコピー）

### 2. GitHub に登録（お知らせを bot の名前にする）
リポジトリの Settings → Secrets and variables → Actions
- Secrets: `DISCORD_BOT_TOKEN`
- Variables: `DISCORD_UPDATE_CHANNEL_ID`（任意で `DISCORD_CROSSPOST` = `true`）

登録したら Actions → ACTIS Update Discord → Run workflow で `test_notification` を送って確認。
問題なければ Webhook（Discord 側のチャンネル設定と `DISCORD_WEBHOOK_URL`）は消してよい。消すまでは、bot の設定がないときの予備として使われる。

### 3. 常駐させる（Oracle Cloud の Always Free）

本番は Oracle Cloud の無料 VM で動かす（2026-12-01 決定）。受け口（外からの通信）は要らないので、ポートを開ける設定は不要。

1. Oracle Cloud のコンソール → コンピュート → インスタンス → インスタンスの作成
   - イメージ: Ubuntu 24.04（Canonical Ubuntu）
   - シェイプ: `VM.Standard.E2.1.Micro`（AMD・1GB、「Always Free 対象」の表示があるもの）。
     `VM.Standard.A1.Flex`（Arm）でもよいが、東京では空きがなく作れないことがある
   - SSH キー: 「秘密キーを保存」で鍵をダウンロードしておく
2. 作成できたら、表示されたパブリック IP に SSH で入る
   ```sh
   ssh -i ダウンロードした鍵 ubuntu@<パブリックIP>
   ```
3. VM 上で初期設定を実行（Node 22・スワップ・実行ユーザー・自動起動まで入る）。
   リポジトリは非公開なので、先に GitHub の画面で `bot/deploy/setup-oracle.sh` を PC に保存し、
   `scp -i ダウンロードした鍵 setup-oracle.sh ubuntu@<パブリックIP>:` で VM に送っておく。
   途中で聞かれるトークンは、GitHub の Settings → Developer settings → Fine-grained tokens で作る
   （対象は actis-web だけ、権限は Contents: Read-only だけ）
   ```sh
   sudo bash setup-oracle.sh
   ```
   `main` に入る前に試すときは、保存するファイルもそのブランチのものにし、`sudo ACTIS_BRANCH=ブランチ名 bash setup-oracle.sh`
4. 設定を書いてコマンドを登録し、起動
   ```sh
   sudo nano /etc/actis-bot.env    # DISCORD_BOT_TOKEN・DISCORD_APPLICATION_ID・DISCORD_GUILD_ID など
   sudo -u actis bash -c 'cd /opt/actis-web/bot && set -a && . /etc/actis-bot.env && npm run deploy-commands'
   sudo systemctl restart actis-bot
   journalctl -u actis-bot -f      # 「ログインしました」が出れば OK（Ctrl+C で抜ける）
   ```

VM を再起動しても自動で立ち上がり、落ちても10秒後に起動し直す。
bot のコードを更新したら VM で `sudo actis-bot-update`（コマンドの定義も変えたときは `sudo actis-bot-update --commands`）。

GitHub のトークンの期限が切れると、更新と「最新情報」が動かなくなる。作り直して `/etc/actis-bot.env` の `GITHUB_TOKEN` を書き換え、`sudo systemctl restart actis-bot`。

注意: Oracle は使われていない無料 VM を回収することがある（CPU 使用率がずっと極端に低いなど）。止まっていたら、コンソールでインスタンスを起動し直す。止まっていてもお知らせは Actions から届く。

### ほかの場所で動かす場合
```sh
cd bot
cp .env.example .env    # 値を入れる
npm ci
npm run deploy-commands # コマンドを登録（DISCORD_GUILD_ID があればそのサーバーにすぐ反映）
npm start
```

Docker で動かす場合:
```sh
docker build -t actis-bot bot/
docker run -d --restart unless-stopped --env-file bot/.env --name actis-bot actis-bot
```

置き場所はどこでもよい（Node 22 が動き、外向きの通信ができれば受け口は不要）。
VPS・Fly.io・Railway・自宅の PC/Raspberry Pi など。止まっている間もお知らせは Actions から届くが、コマンドと状態表示は使えない。

## 確認
```sh
npm test                                   # 文面・番号の並び・深夜判定
DRY_RUN=true node scripts/announce.js ../.github/update-notes/v0.2.2.1.md   # 送らずに中身を表示
```

お知らせに画像を付けるときは、同じ場所に `v0.3.1-1.png` 〜 `v0.3.1-4.png` を置く（4枚まで。bot に「ファイルを添付」の権限が要る。断られたら文章だけで送る）。

```sh
node scripts/deploy-commands.js --dry-run  # 登録するコマンドを表示
```
