import { defineConfig } from "vite";
import Icons from "unplugin-icons/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import { fileURLToPath, URL } from "node:url";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss(), Icons({ compiler: "jsx", jsx: "react" })],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'wb-quant', test: /\/src\/components\/(?:workbenches\/quant|shell\/sidebar\/QuantStrategyExplorer)\//, maxSize: 250_000 },
            { name: 'wb-research', test: /\/src\/components\/(?:workbenches\/research|shell\/(?:sidebar\/ResearchStudyExplorer|right-sidebar\/ResearchDockPanel))\//, maxSize: 250_000 },
            { name: 'wb-coding', test: /\/src\/components\/(?:workbenches\/coding|shell\/(?:sidebar\/EngineeringWorkspaceTree|right-sidebar\/CodingDockPanel))\//, maxSize: 250_000 },
            { name: 'wb-bots', test: /\/src\/components\/workbenches\/bots\/(?:BotsWorkbenchPane|BotRoomChat|BotsRoomSidebar)/, maxSize: 250_000 },
            { name: 'settings', test: /\/src\/(?:features\/ai-setup|components\/modals)\//, maxSize: 250_000 },
            { name: 'shell', test: /\/src\/components\/shell\//, maxSize: 300_000 },
            { name: 'syntax', test: /node_modules\/highlight\.js\//, maxSize: 300_000 },
            // Keep the renderer's parser plugins with the app entry. Splitting
            // remark-math/rehype-katex away from micromark creates a broken
            // cross-chunk tokenizer in the macOS WebKit production runtime.
            { name: 'katex', test: /node_modules\/katex\//, maxSize: 300_000 },
            { name: 'react', test: /node_modules\/(?:react|react-dom|scheduler)\//, maxSize: 300_000 },
          ],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
