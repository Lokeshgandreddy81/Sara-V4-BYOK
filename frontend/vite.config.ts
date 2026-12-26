import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import Sitemap from "vite-plugin-sitemap";

/**
 * Node needs `with: { type: "json" }` to import JSON. Vite's development server answers with
 * JavaScript, which a browser refuses for such an import, so the model list would never load.
 */
const jsonImportsInDevelopment: Plugin = {
  name: "json-imports-in-development",
  apply: "serve",
  enforce: "pre",
  transform: (code, id) =>
    /\/contracts\/src\/types\/models\.ts$/.test(id)
      ? code.replace(/,\s*\{\s*with: \{ type: "json" \},?\s*\}/, "")
      : null,
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "VITE_");

  return {
    base: "/",
    plugins: [
      jsonImportsInDevelopment,
      react(),
      tailwindcss(),
      Sitemap({
        hostname: env.VITE_SITE_URL || "https://tosara.in",
        dynamicRoutes: ["/privacy", "/terms"],
        exclude: ["/sign-in", "/welcome"],
      }),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
        "@charan-interiors/contracts": path.resolve(
          import.meta.dirname,
          "../packages/contracts/src/browser.ts"
        ),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/pdfjs-dist")) return "pdfjs";
            if (id.includes("node_modules/pdf-lib")) return "pdf-lib";
            if (
              id.includes("node_modules/lucide-react") ||
              id.includes("node_modules/simple-icons")
            )
              return "icons";
            if (id.includes("node_modules/heic2any")) return "heic2any";
            if (id.includes("node_modules/@xyflow") || id.includes("node_modules/@dagrejs"))
              return "xyflow";
            if (id.includes("src/features/benchmarks/components/data")) return "benchmark-data";
            if (
              id.includes("node_modules/monaco-editor") ||
              id.includes("node_modules/@monaco-editor") ||
              id.includes("node_modules/vscode-languageserver") ||
              id.includes("node_modules/vscode-jsonrpc")
            )
              return "monaco";
            if (
              id.includes("node_modules/react") ||
              id.includes("node_modules/react-dom") ||
              id.includes("node_modules/react-router")
            )
              return "react-vendor";
          },
        },
      },
      chunkSizeWarningLimit: 1600,
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: env.VITE_API_URL || process.env.VITE_API_URL || "http://localhost:3000",
          changeOrigin: true,
          timeout: 0,
          proxyTimeout: 0,
        },
      },
      hmr: process.env.DISABLE_HMR !== "true",
    },
  };
});
