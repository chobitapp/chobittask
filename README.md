# chobittask

https://chobittask.nanabit.dev

ログイン不要ですぐ使える、個人向けのシンプルなタスク管理アプリです。機能は Todoist を参考に必要なものだけに絞り、毎日すばやく使えることを優先しています。タスクを AI に依頼し、AI に読み取らせて報告を書き戻させることもできます。

## できること

- 受信箱・今日・近日予定・全タスク（完了済みも表示可能）・プロジェクト・検索・完了済み
- クイック追加: `明日 15時 企画書を送る #仕事 p1 @ai` のように書くと、日付・時刻・プロジェクト・優先度・AI への依頼を読み取ります
  - 日付: 今日 / 明日 / 明後日 / 金曜 / 来週水曜 / 今週末 / 12/25 / 1月5日 / 3日後 / 月末
  - 時刻: 15時 / 午後3時半 / 10:30 / 9am
  - 繰り返し: 毎日 / 平日 / 毎週月・木 / 毎月25日 / 隔週 / 3日ごと
- 期日・優先度（p1〜p4）・繰り返し・メモ・やりとり（コメント）
- ドラッグで並べ替え。近日予定では日付をまたいで動かすと期日が変わります
- 完了・削除は通知から取り消せます
- キーボードだけで操作できます（`?` で一覧）
- スマホ対応、ダークモード、PWA（ホーム画面に追加・オフラインで起動）

## AI にタスクを任せる

タスクに `@ai` を付けるか、担当を「AI」にすると AI への依頼になります。依頼は次の順に進みます。

1. 依頼済み（queued）: ユーザーが依頼した
2. 作業中（working）: AI が着手した
3. 確認待ち（review）: AI が報告した。ユーザーが内容を確認して完了にするか、やり直しを依頼する

初期版のタスクはブラウザの中にしか無いため、AI は開いている chobittask のページを通して操作します。

| AI の種類                                        | 使い方                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| ブラウザを操作できる AI（Claude in Chrome など） | ページ上の `window.chobittask` を呼びます。設定画面に AI へ渡す指示文があります           |
| WebMCP が有効な Chrome とつないだ AI             | `document.modelContext` に登録したツール（`chobittask_list_ai_requests` など）を使います  |
| チャットの AI                                    | タスク詳細の「依頼文をコピー」で依頼文を渡し、返答を「AI の返答として記録」で貼り付けます |

AI 向けの説明は [`public/llms.txt`](public/llms.txt)、API の全文はページ上で `chobittask.help()` を実行すると読めます。

```js
const tasks = await chobittask.listAiRequests();
await chobittask.start(tasks[0].id);
await chobittask.report(tasks[0].id, "やったことと結果");
```

### AI に chobittask の扱い方を覚えさせる（Agent Skill）

[`plugins/chobittask/skills/chobittask`](plugins/chobittask/skills/chobittask/SKILL.md) は、chobittask の URL や、WebMCP のツールと `window.chobittask` の使い分け、AI 依頼の進め方を AI に伝える Agent Skill です。入れておくと「chobittask のタスク一覧を見せて」「chobittask の AI 依頼をこなして」のように頼むだけで、AI がこの skill を読んで操作します。

Skill はブラウザにつなぐ手段の代わりにはなりません。Claude in Chrome や、後述の Chrome DevTools MCP など、AI がブラウザを操作できる状態にしておく必要があります。

Claude Code では、このリポジトリをプラグインのマーケットプレイスとして追加します。

```
/plugin marketplace add chobitapp/chobittask
/plugin install chobittask@chobittask
```

claude.ai や Claude Desktop では、skill のフォルダを zip にして、設定の Skills からアップロードします。

```bash
cd plugins/chobittask/skills && zip -r chobittask.zip chobittask
```

### Chrome DevTools MCP で WebMCP のツールを使う

Claude Code などの AI から、普段使っている Chrome で開いた chobittask のタブを WebMCP のツールで操作できます。2026 年 12 月時点で WebMCP は Chrome のオリジントライアル中（Chrome 149〜162、2027-03-30 まで）です。chobittask は本番の URL でトライアルに登録しているので、Chrome 149 以降ならフラグを有効にしなくても使えます。トークンは `index.html` にあり、期限が来たら差し替えます。

1. `chrome://inspect/#remote-debugging` でリモートデバッグを有効にする
2. AI の MCP 設定で `chrome-devtools-mcp` に `--autoConnect` と `--categoryExperimentalWebmcp` を付ける。初めて接続する時に Chrome が許可を求める
3. AI は `list_webmcp_tools` と `execute_webmcp_tool` で操作する

ローカルの開発サーバー（localhost）にはトークンが効かないので、`chrome://flags/#enable-webmcp-testing` を Enabled にして試します。

`--autoConnect` は普段の Chrome のプロファイルにつなぐので、AI はそのプロファイル全体（他のタブやログイン状態）を操作できるようになります。分けたい場合は、別の `--user-data-dir` と `--remote-debugging-port=9222` で Chrome を起動し、`--autoConnect` の代わりに `--browserUrl http://127.0.0.1:9222` を使います。タスクはプロファイルごとに保存されるので、その場合は使うプロファイルにタスクがあることを確かめてください。

## 開発

Cloudflare の CLI は [`cf`](https://developers.cloudflare.com/cf/)（1.0 RC）を使っています。プロジェクトの devDependencies に入っているので、別途インストールは不要です。設定は `cloudflare.config.ts` にあり、Wrangler の設定ファイルはありません。

```bash
pnpm install
pnpm dev        # cf dev。http://localhost:5173
pnpm test       # 自然文の解釈・繰り返し・データ操作のテスト
pnpm lint       # Biome
pnpm typecheck  # cf workers types で Worker の型を生成してから tsc
pnpm preview    # 本番ビルドをローカルの Workers ランタイムで確認
```

## デプロイ（Cloudflare Workers）

```bash
pnpm exec cf auth login
pnpm run deploy   # 型チェックのあと cf deploy
```

公開先は nanabit アカウントの `chobittask.nanabit.dev` です（`cloudflare.config.ts` の `domains`）。このディレクトリには `cf auth activate nanabit` で nanabit プロファイルを結び付けています。別の環境でデプロイする時も、先に `pnpm exec cf auth whoami` で操作先のアカウントを確認してください。

タスクはドメインごとにブラウザへ保存されるため、URL が複数あるとデータが分かれます。そのため workers.dev の URL は無効にしています。

`pnpm exec cf deploy --dry-run` で、ログインせずにビルドと設定を確かめられます。CI では `cf auth login` の代わりに環境変数 `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を設定します。

静的アセットは Worker を起動せずに配信し、Worker が動くのは `/api/*` だけです（`cloudflare.config.ts` の `runWorkerFirst`）。静的アセットへのリクエストは無料・無制限のため、ログイン機能を入れるまでは Workers の無料枠で運用できます。

## 構成

```
src/
  lib/          UI に依存しないロジック
    parse.ts      クイック追加の自然文解釈
    recurrence.ts 繰り返しの次回日の計算
    ops.ts        データ操作（純粋関数）と一覧の抽出
    store.ts      状態の保持・保存・取り消し
    storage.ts    保存先の差し替え口（初期版は localStorage）
    app.ts        UI と AI が共通で使う操作
    ai.ts         window.chobittask と WebMCP
  components/   画面
worker/         Cloudflare Workers のエントリ（/api/*）
cloudflare.config.ts  Workers の設定（cf CLI）
public/         llms.txt・PWA のファイル
```

今後の予定は [docs/roadmap.md](docs/roadmap.md) にあります。
