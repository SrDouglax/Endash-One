import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const CHUNKS = [
  { name: "react", test: /node_modules[\\/](\.pnpm[\\/])?(react|react-dom|scheduler|react-compiler-runtime)[@\\/]/ },
  { name: "flow", test: /node_modules[\\/](\.pnpm[\\/])?(@xyflow|d3-[a-z]+|classcat|zustand)[@+\\/]/ },
  { name: "motion", test: /node_modules[\\/](\.pnpm[\\/])?(motion|framer-motion|motion-dom|motion-utils)[@\\/]/ },
  { name: "protocol", test: /(packages[\\/]protocol[\\/]|node_modules[\\/](\.pnpm[\\/])?zod[@\\/])/ },
  { name: "icons", test: /node_modules[\\/](\.pnpm[\\/])?lucide-react[@\\/]/ },
];

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5317,
    strictPort: false,
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    rolldownOptions: {
      onLog(level, log, handler) {
        if (log.code === "MODULE_LEVEL_DIRECTIVE" && log.message.includes("use no memo")) return;
        handler(level, log);
      },
      output: { codeSplitting: { groups: CHUNKS } },
    },
  },
});
