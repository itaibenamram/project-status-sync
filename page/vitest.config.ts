import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { ACCESS_TEAM_DOMAIN: "https://test.cloudflareaccess.com", ACCESS_AUD: "test-aud" } },
    }),
  ],
});
