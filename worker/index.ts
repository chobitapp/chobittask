/**
 * Cloudflare Workers のエントリ。
 * 画面と静的ファイルは assets から Worker を起動せずに配信されるため、ここに来るのは /api/* だけ
 * （cloudflare.config.ts の runWorkerFirst）。そのため静的アセットへの受け渡しは書いていない。
 * Google ログインと D1 への保存、AI 向けのリモート MCP エンドポイントは、ここに追加していく。
 * Env の型は cloudflare.config.ts から `cf workers types` で生成される。
 */
export default {
  async fetch(request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, name: "chobittask" });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
