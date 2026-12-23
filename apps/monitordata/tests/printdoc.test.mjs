import test from 'node:test'
import assert from 'node:assert/strict'
import { cssText, printDoc } from '../src/printdoc.js'

test('a name with markup in it stays text on the printed page, in the page footer too', () => {
  const html = printDoc({ title: 'Trend table', who: '</style><script>x()</script>', body: '' })
  assert.equal(html.match(/<\/style>/g).length, 1)
  assert.ok(!html.includes('<script'))
  assert.equal(cssText('A "B" \\ C'), 'A \\"B\\" \\\\ C')
})
