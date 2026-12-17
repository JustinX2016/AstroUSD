import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const sdkEntry = fileURLToPath(new URL("../sdk/ts/src/index.ts", import.meta.url));
const sdkRoot = fileURLToPath(new URL("../sdk/ts", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@ausd/sdk": sdkEntry },
  },
  server: {
    port: 5180,
    fs: { allow: [".", sdkRoot] },
    proxy: {
      "/api/mainnet-rpc": {
        target: "https://rpc.gno.land",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/mainnet-rpc/, "") || "/",
      },
      "/api/mainnet-pull": {
        target: "https://www.astroteam.site",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/mainnet-pull/, "/api/mainnet/pull"),
      },
      "/api/onyx-rpc": {
        target: "https://gnoland-testnet-rpc.itrocket.net",
        changeOrigin: true,
        rewrite: () => "/",
      },
      "/api/pull": {
        target: "https://www.astroteam.site",
        changeOrigin: true,
      },
    },
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900,
  },
});
