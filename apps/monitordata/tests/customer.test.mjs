// The customer page (/monitor-review/): the same tool as the hub section, with no sign-in and nothing from the
// hub. Run: npm test --prefix apps/monitordata
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { columnShown, CUSTOMER_APPROVED } from '../src/edition.js'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const rel = (p) => relative(ROOT, p).replace(/\\/g, '/')

/** Every file the page's code reaches through imports (relative ones followed; package names collected). */
function importGraph(entry) {
  const files = new Set(), packages = new Set()
  const IMPORT = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g
  const visit = (file) => {
    if (files.has(file)) return
    files.add(file)
    if (!/\.(m?js|jsx)$/.test(file)) return
    for (const m of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const spec = m[1] || m[2] || m[3]
      if (!spec.startsWith('.')) { packages.add(spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/')); continue }
      const base = normalize(join(dirname(file), spec))
      const found = ['', '.js', '.jsx', '.mjs'].map(e => base + e).find(p => existsSync(p) && !/[\\/]$/.test(p))
      assert.ok(found, `${rel(file)} imports ${spec}, which does not exist`)
      visit(found)
    }
  }
  visit(entry)
  return { files: [...files].map(rel), packages: [...packages] }
}

test('the customer page reaches nothing of the hub: no shell, no sign-in, no Firebase, no activity log, no service worker', () => {
  const { files, packages } = importGraph(fileURLToPath(new URL('../customer/main.jsx', import.meta.url)))
  assert.ok(files.includes('apps/monitordata/src/App.jsx'), 'the page runs the same App as the hub section')
  const banned = files.filter(f => /^apps\/hub\/|^shared\/(firebase|activity|activity-core|register-sw|gate|updateGuard|auth)[^/]*\.js$/.test(f))
  assert.deepEqual(banned, [])
  assert.deepEqual(packages.filter(p => /^(firebase|@firebase|workbox)/.test(p)), [])
})

test('the customer edition never offers an inferred or unnamed parameter; staff see inferred ones, unnamed on request', () => {
  const named = { key: 'HR' }, inferred = { key: 'PI', inferred: true }, unnamed = { key: 'm9-3', unnamed: true }
  assert.equal(columnShown(named, 'customer'), true)
  assert.equal(columnShown(inferred, 'customer'), false)
  assert.equal(columnShown(unnamed, 'customer', true), false)
  assert.equal(columnShown(inferred, 'hub'), true)
  assert.equal(columnShown(unnamed, 'hub'), false)
  assert.equal(columnShown(unnamed, 'hub', true), true)
  assert.equal(typeof CUSTOMER_APPROVED, 'boolean')
})

test('the site build publishes it at /monitor-review/ and keeps it out of the staff phones\' offline copy', () => {
  const build = readFileSync(join(ROOT, 'scripts/build.mjs'), 'utf8')
  assert.match(build, /dir: 'apps\/monitordata', path: 'monitor-review'/)
  assert.match(build, /'monitor-review\/\*\*'/)
  assert.match(readFileSync(new URL('../vite.customer.config.js', import.meta.url), 'utf8'), /base: '\/monitor-review\/'/)
  const page = readFileSync(new URL('../customer/index.html', import.meta.url), 'utf8')
  assert.match(page, /name="robots" content="noindex/)
  assert.doesNotMatch(page, /gate\.js|register-sw/)
})
