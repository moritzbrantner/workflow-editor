import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const exampleDir = fileURLToPath(new URL("./", import.meta.url));
const rootDir = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig({
  root: exampleDir,
  base: "./",
  // Its own dependency cache: a server with another config would discard a shared one.
  cacheDir: path.resolve(rootDir, "node_modules/.vite/workbench"),
  plugins: [tailwindcss()],
  build: {
    // Offline native typing ships the compiler and ES2022/DOM declaration text (~6.5 MB
    // uncompressed). Keep that vendor asset separate so editor changes reuse its cache.
    chunkSizeWarningLimit: 7200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "typescript", test: /node_modules[\\/]typescript[\\/]lib/ }],
        },
      },
    },
  },
  resolve: {
    alias: [
      {
        find: "react/jsx-dev-runtime",
        replacement: path.resolve(rootDir, "node_modules/react/jsx-dev-runtime.js"),
      },
      {
        find: "react/jsx-runtime",
        replacement: path.resolve(rootDir, "node_modules/react/jsx-runtime.js"),
      },
      {
        find: "react-dom/client",
        replacement: path.resolve(rootDir, "node_modules/react-dom/client.js"),
      },
      {
        find: "react-dom",
        replacement: path.resolve(rootDir, "node_modules/react-dom/index.js"),
      },
      {
        find: "react",
        replacement: path.resolve(rootDir, "node_modules/react/index.js"),
      },
      {
        find: "lucide-react",
        replacement: path.resolve(rootDir, "node_modules/lucide-react/dist/esm/lucide-react.mjs"),
      },
      {
        find: /^@moritzbrantner\/ui$/,
        replacement: path.resolve(rootDir, "node_modules/@moritzbrantner/ui/dist/index.js"),
      },
      {
        // Subpath entries must resolve before the package-root alias captures them.
        find: /^@moritzbrantner\/workflow-editor\/compiler$/,
        replacement: path.resolve(rootDir, "src/compiler.ts"),
      },
      {
        find: "@moritzbrantner/workflow-editor",
        replacement: path.resolve(rootDir, "src/index.ts"),
      },
      {
        find: "@moritzbrantner/workflow-editor/core",
        replacement: path.resolve(rootDir, "src/core.ts"),
      },
      {
        find: "@moritzbrantner/workflow-editor/react",
        replacement: path.resolve(rootDir, "src/react.tsx"),
      },
    ],
  },
});
