import { defineConfig } from "vitest/config";

// テストは純粋なロジックのみを対象にするため、Cloudflare プラグインを読み込まない設定を分けている
export default defineConfig({
  test: { include: ["tests/**/*.test.ts"] },
});
