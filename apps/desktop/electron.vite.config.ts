import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const chunks = [
  { name: 'react', test: /node_modules[\\/](\.pnpm[\\/])?(react|react-dom|scheduler|react-compiler-runtime)[@\\/]/ },
  { name: 'flow', test: /node_modules[\\/](\.pnpm[\\/])?(@xyflow|d3-[a-z]+|classcat|zustand)[@+\\/]/ },
  { name: 'motion', test: /node_modules[\\/](\.pnpm[\\/])?(motion|framer-motion|motion-dom|motion-utils)[@\\/]/ },
  { name: 'protocol', test: /(packages[\\/]protocol[\\/]|node_modules[\\/](\.pnpm[\\/])?zod[@\\/])/ },
  { name: 'icons', test: /node_modules[\\/](\.pnpm[\\/])?lucide-react[@\\/]/ },
]

export default defineConfig({
  main: {},
  preload: {
    build: {
      rolldownOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
    },
  },
  renderer: {
    server: { host: '127.0.0.1' },
    plugins: [react()],
    build: {
      assetsInlineLimit: 0,
      rolldownOptions: {
        onLog(level, log, handler) {
          if (log.code === 'MODULE_LEVEL_DIRECTIVE' && log.message.includes('use no memo')) return
          handler(level, log)
        },
        output: { codeSplitting: { groups: chunks } },
      },
    },
  },
})
