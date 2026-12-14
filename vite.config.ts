import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Hosts allowed to reach the dev server, supplied per-run by the environment.
const extraHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)

export default defineConfig({
  appType: 'mpa',
  plugins: [react()],
  server: extraHosts.length > 0 ? { allowedHosts: extraHosts } : {},
  preview: extraHosts.length > 0 ? { allowedHosts: extraHosts } : {},
  build: {
    // Vela is a large canvas charting engine and is deliberately lazy-loaded.
    // Keeping it in its own named chunk makes that boundary visible and avoids
    // re-downloading it when only application code changes.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: { vela: ['@luxalgo/vela'] },
      },
    },
  },
})
