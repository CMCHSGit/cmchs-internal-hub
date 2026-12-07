// The customer page (/monitor-review/): customer/index.html built on its own, into apps/monitordata/dist,
// which scripts/build.mjs copies to /monitor-review/. Same code as the hub section (src/), customer edition.
// Run: npm run build:customer --prefix apps/monitordata   (dev: npm run dev:customer --prefix apps/monitordata)
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
// The logo and icon, copied from the hub's brand folder so the page stands on its own (it may move to its own domain).
const BRAND = ['logo-full-colour.png', 'logo-full-dark.png', 'logo-mark.png']

function brandFiles() {
  return {
    name: 'monitor-review-brand',
    // dev: serve them from the hub's folder
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = BRAND.find(n => req.url?.split('?')[0].endsWith('/brand/' + n))
        if (!name) return next()
        res.setHeader('Content-Type', 'image/png')
        res.end(readFileSync(here(`../hub/public/brand/${name}`)))
      })
    },
    // build: emit them beside the page
    generateBundle() {
      for (const name of BRAND) this.emitFile({ type: 'asset', fileName: `brand/${name}`, source: readFileSync(here(`../hub/public/brand/${name}`)) })
    },
  }
}

export default defineConfig({
  root: here('./customer'),
  base: '/monitor-review/',
  publicDir: false,
  plugins: [react(), brandFiles()],
  build: {
    outDir: here('./dist'),
    emptyOutDir: true,
    // the page is opened on its own, not by the hub: no shared chunk names to keep stable
    chunkSizeWarningLimit: 900,
  },
  server: { port: 5190, strictPort: true },
})
