import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

function buildId(): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  try {
    const sha = execSync("git rev-parse --short=12 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    return `${stamp}-${sha}`;
  } catch {
    return stamp;
  }
}

const version = process.env.FINALECHAT_VERSION || buildId();

export default defineConfig({
  plugins: [
    react(),
    {
      // Identify the installed shell even offline. Embedding the release
      // stamp in application JS would change its URL on every deployment.
      name: "finalechat-client-version",
      transformIndexHtml() {
        return [{ tag: "meta", attrs: { name: "finalechat-version", content: encodeURIComponent(version) } }];
      },
    },
    {
      // The Go module embeds dist/ and Git tracks an empty marker there so a
      // fresh checkout still compiles; emptyOutDir removes it, so restore it.
      name: "finalechat-keep-marker",
      writeBundle(options) {
        if (options.dir) writeFileSync(join(options.dir, ".gitkeep"), "");
      },
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  build: {
    outDir: "../internal/webassets/dist",
    emptyOutDir: true,
    sourcemap: false,
    // A single stylesheet also keeps CSS-only changes from invalidating
    // the URLs of otherwise byte-identical JavaScript modules.
    cssCodeSplit: false,
    target: "es2022",
    rollupOptions: {
      input: {
        main: "index.html",
        sw: "sw/sw.ts",
      },
      output: {
        // Keep these static imports in the HTML module preloads for
        // offline installation, including the less frequently used screens.
        codeSplitting: {
          groups: [
            // Keep styles in source order across JS groups. Shared screen
            // dependencies stay reusable when just Thread or Inbox changes.
            { name: "style", test: /\.css$/ },
            { name: "vendor", test: /[\\/]node_modules[\\/]/ },
            { name: "client", test: /[\\/]src[\\/]lib[\\/]/ },
            { name: "pages", test: /[\\/]src[\\/]screens[\\/](?!(?:Thread|Inbox)\.tsx$)[^\\/]+\.tsx$/ },
          ],
        },
        entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/version": "http://127.0.0.1:8787",
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: false },
      "/AGENTS.md": "http://127.0.0.1:8787",
      "/install.sh": "http://127.0.0.1:8787",
    },
  },
});
