# 今後の予定

## Google ログインと端末間の同期

ログインしていない間は今と同じくブラウザに保存し、Google でログインしたらサーバー（Cloudflare D1）に保存して、スマホなど他の端末でも使えるようにする。

- 認証: Google の OAuth を Worker で受け、セッションを Cookie で持つ
- 保存: D1 にユーザーごとのタスクとプロジェクトを保存する。`cloudflare.config.ts` に `bindings.d1({ name })` で宣言し、スキーマの変更は `cf d1 migrations apply` で適用する。無料枠（5GB・1日500万行の読み取り）で個人利用は収まる見込み
- 同期: `src/lib/storage.ts` の `StorageAdapter` に D1 と同期する実装を足す。操作は `src/lib/ops.ts` の純粋関数で表しているので、サーバー側でも同じ関数で適用できる
- 初回ログイン時: ブラウザにあるタスクをサーバーへ取り込む

## AI 向けのリモート MCP サーバー

データがサーバーに置かれるようになったら、Worker に MCP エンドポイント（`/mcp`）を追加し、Claude などの AI がブラウザを開かずにタスクを読み書きできるようにする。ツールは今 WebMCP で公開しているもの（`src/lib/ai.ts`）と揃える。認証は OAuth で、ユーザーが AI ごとに許可する。

## 検討中

- サブタスク
- ラベルとフィルタ
- 期日の通知（Web Push）
