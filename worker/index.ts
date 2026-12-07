/**
 * Cloudflare Workers のエントリ。
 * 画面と静的ファイルは assets から Worker を起動せずに配信されるため、ここに来るのは /api/* だけ。
 * Google ログインと D1 への保存、AI 向けのリモート MCP エンドポイントは、ここに追加していく。
 */
interface Env {
  ASSETS: Fetcher;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, name: "chobittask" });
    }
    if (url.pathname.startsWith("/api/")) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
