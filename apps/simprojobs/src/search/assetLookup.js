/* The serial-number and asset-number half of Find: look for customer assets with what was typed, then for the jobs those assets are attached to.
   Read only (every call is a GET through the hub's Simpro relay). No React and no DOM, so the tests run it as it is. */
import { SCAN_PAGES, assetJobsByTerm, findAttachedJobs, scanAssets } from './attached.js'
import { parseTerms, searchAssets } from './search.js'

export { SCAN_PAGES }
/** Customer assets whose jobs are looked up at once; more than this and the page says so. */
export const MAX_ASSETS = 10

/** A word that could be a serial or asset number: it has a digit and is at least four characters ("AG4-34001182", "6540"). */
export const looksLikeId = (term) => /\d/.test(term) && String(term).length >= 4

/** Whether what was typed has such a word, so the asset lookup is worth running without being asked. */
export const wantsAssets = (text) => parseTerms(text).some(looksLikeId)

/**
 * Customer assets that match `text` and the jobs they are attached to.
 *   scan: read every customer asset and look through them here (slower), for when Simpro won't search assets itself.
 *   onProgress(text): a sentence about what is happening.   isCancelled(): true when a newer search has started.
 * Returns { terms, assets, filters, scanned, scanCapped, attached, assetsCut, extra }:
 *   assets: the matching assets.   attached: { scanned, capped, refused, failed } about the job lookup, or null when there were no assets.
 *   extra: one Map per word of the jobs found through assets, to give to searchJobs / findJobs as `extra`, or null when there are none.
 */
export async function lookupAssets({ call, batchGet, companyId, text, stage = '', scan = false, onProgress = () => {}, isCancelled = () => false }) {
  const terms = parseTerms(text)
  let found = { assets: [], filters: [] }
  let scanned = false, scanCapped = false
  if (scan) {
    onProgress('Reading every customer asset…')
    const r = await scanAssets({ batchGet, companyId, terms, isCancelled, onProgress: ({ pages, found: n }) => onProgress(`Read ${pages} pages of customer assets (${n} found so far)…`) })
    found = { assets: r.assets, filters: [] }
    scanned = true
    scanCapped = r.capped
  } else {
    onProgress('Looking at customer assets…')
    found = await searchAssets(call, companyId, text).catch(() => ({ assets: [], filters: [], failed: true }))
  }
  const base = { terms, assets: found.assets, filters: found.filters, scanned, scanCapped, attached: null, assetsCut: 0, extra: null }
  if (!found.assets.length || isCancelled()) return base

  // The jobs those assets are attached to: Simpro can't be asked directly, so the jobs at their sites are looked through.
  const use = found.assets.slice(0, MAX_ASSETS)
  onProgress('Looking for the jobs those assets are attached to…')
  const attached = await findAttachedJobs({
    call, batchGet, companyId, assets: use, stage, isCancelled,
    onProgress: ({ done, total, what }) => onProgress(what === 'sites' ? 'Listing the jobs at the asset’s site…' : `Looking through ${what}: ${done} of ${total}…`),
  }).catch((err) => ({ failed: err.message || String(err), byAsset: new Map() }))
  return {
    ...base,
    assetsCut: found.assets.length - use.length,
    attached: { scanned: attached.scanned || 0, capped: !!attached.capped, refused: !!attached.refused, failed: attached.failed || '' },
    extra: assetJobsByTerm(terms, use, attached.byAsset),
  }
}

/** Does the lookup have anything to say about job lists (an unfinished or failed lookup should not hide results)? */
export const hasAssetJobs = (lookup) => !!lookup?.extra && lookup.extra.some((m) => m && m.size)
