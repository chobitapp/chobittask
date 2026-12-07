import { defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "chobittask",
    compatibilityDate: "2026-12-01",
    entrypoint,
    observability: { enabled: true },
    assets: {
      // SPA なので未知のパスは index.html を返す
      notFoundHandling: "single-page-application",
      // Worker を起動するのは /api/* だけにする。静的アセットへのリクエストは Worker を起動せず、無料枠を消費しない
      runWorkerFirst: ["/api/*"],
    },
  },
});
