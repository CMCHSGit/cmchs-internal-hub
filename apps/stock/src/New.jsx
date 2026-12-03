/* Set up a stock take from MoneyWorks' product export (stock admins): what to export, the file, a preview of what's in it
   and anything wrong, what to count (which products, which categories), the areas, and a name. Nothing is saved until
   "Set up stock take"; MoneyWorks is never written to. */
import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, FileUp, X } from 'lucide-react'
import { Alert, Button } from '../../../shared/ui/index.jsx'
import {
  buildStocktake, categoriesOf, cleanAreas, COLUMNS, defaultName, fmtMoney, fmtNum, readExport, scopeProducts, summarise, WHICH,
} from './model.js'
import { createStocktake, hasDatabase } from './store.js'

const MAX_BYTES = 20 * 1024 * 1024

export function NewStocktake({ by, onDone }) {
  const [file, setFile] = useState(null) // { name, read }
  const [which, setWhich] = useState('stocked')
  const [cats, setCats] = useState(null) // null = every category
  const [areasText, setAreasText] = useState('Store room')
  const [name, setName] = useState(defaultName())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const input = useRef(null)

  async function take(f) {
    setError('')
    if (!f) return
    if (f.size > MAX_BYTES) return setError('That file is too big for a product export. Check it’s the right one.')
    const text = await f.text()
    setFile({ name: f.name, read: readExport(text) })
    setCats(null)
  }
  async function useSample() {
    const { sampleExport } = await import('./sample.js')
    setFile({ name: 'Made-up export.txt', read: readExport(sampleExport()) })
    setCats(null)
  }

  const products = file?.read.products || []
  const allCats = useMemo(() => categoriesOf(products), [products])
  const scoped = useMemo(() => scopeProducts(products, { which, categories: cats }), [products, which, cats])
  const sum = useMemo(() => (products.length ? summarise(products, scoped) : null), [products, scoped])
  const areas = cleanAreas(areasText)
  const blocked = !file || file.read.problems.length > 0 || !scoped.length || !areas.length || !name.trim()

  async function save() {
    setSaving(true)
    setError('')
    try {
      const built = buildStocktake({ products, which, categories: cats, areas, name, fileName: file.name })
      const id = await createStocktake(built, by)
      onDone(id, built.doc.productCount)
    } catch (e) {
      console.error(e)
      setError(e?.code === 'permission-denied'
        ? 'The database refused it. You may not be a stock admin, or the new rules may not be published yet.'
        : 'It didn’t save. Check your connection and try again.')
      setSaving(false)
    }
  }

  const toggleCat = (c) => {
    const now = new Set(cats ?? allCats.map((x) => x.name))
    now.has(c) ? now.delete(c) : now.add(c)
    setCats(now.size === allCats.length ? null : [...now])
  }
  const catOn = (c) => !cats || cats.includes(c)

  return (
    <div className="st-new">
      <div className="st-head">
        <div>
          <p className="st-overline">Stock take</p>
          <h1 className="st-title">New stock take</h1>
          <p className="st-sub">From MoneyWorks’ product export. Nothing is saved until you set it up, and MoneyWorks is never changed.</p>
        </div>
      </div>

      <section className="st-card st-step">
        <h2 className="st-h2"><span className="st-num-badge">1</span> In MoneyWorks</h2>
        <ol className="st-howto">
          <li><strong>Start Stocktake</strong> (Command › Stocktake). It takes a snapshot of every product’s quantity to count against.</li>
          <li><strong>Show › Items</strong>, select every product, then <strong>File › Export</strong> as tab-delimited text with at least these columns: {COLUMNS.map((c, i) => <span key={c.col}><code>{c.col}</code>{i < COLUMNS.length - 1 ? ', ' : '.'}</span>)}</li>
          <li>From now until the count is signed off, no stock in or out, or note what moved.</li>
        </ol>
      </section>

      <section className="st-card st-step">
        <h2 className="st-h2"><span className="st-num-badge">2</span> The export</h2>
        <div
          className={`st-drop${drag ? ' on' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files?.[0]) }}
        >
          <FileUp size={28} aria-hidden="true" />
          <p>{file ? <><strong>{file.name}</strong>: {fmtNum(file.read.products.length)} products</> : 'Drop the export here, or'}</p>
          <div className="st-drop-actions">
            <Button variant="secondary" onClick={() => input.current?.click()}>{file ? 'Choose another file' : 'Choose the file'}</Button>
            {!hasDatabase() && <Button variant="ghost" onClick={useSample}>Use a made-up export</Button>}
          </div>
          <input ref={input} type="file" accept=".txt,.tsv,.csv,text/plain,text/tab-separated-values" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        {error && !file && <Alert tone="critical" title={error} />}
        {file?.read.problems.map((p) => <Alert key={p} tone="critical" title="This file can’t be used">{p}</Alert>)}
      </section>

      {sum && file.read.problems.length === 0 && (
        <>
          <section className="st-card st-step">
            <h2 className="st-h2"><span className="st-num-badge">3</span> What’s in it</h2>
            <div className="st-tiles">
              <Tile label="Products in the file" value={fmtNum(sum.total)} note={`${fmtNum(sum.stocked)} stocked, ${fmtNum(sum.onHand)} holding stock`} />
              <Tile label="Value at cost" value={fmtMoney(sum.valueAll)} note="Every product with stock, at MoneyWorks’ cost" />
              <Tile label="Barcodes" value={fmtNum(products.filter((p) => p.barcode).length)} note="The rest are found by code or name, or get a shelf label" />
            </div>
            <ul className="st-checks">
              <Check1 ok={sum.snapshot} good="Taken after Start Stocktake: counts are compared with MoneyWorks’ snapshot."
                bad="No snapshot in this export (StockTakeStartQty is 0 everywhere). Counts would be compared with stock on hand now. Fine for a dry run; for the real count, Start Stocktake in MoneyWorks first and export again." />
              {sum.snapshot && <Check1 ok={!sum.moved.length} good="No stock has moved since the snapshot."
                bad={`${fmtNum(sum.moved.length)} ${sum.moved.length === 1 ? 'product has' : 'products have'} moved since the snapshot (stock on hand isn’t the snapshot). The count is still against the snapshot, as in MoneyWorks; note what moved.`} />}
              <Check1 ok={!sum.negative.length} good="No negative stock."
                bad={`${fmtNum(sum.negative.length)} ${sum.negative.length === 1 ? 'product has' : 'products have'} negative stock. Best fixed in MoneyWorks before counting: ${sum.negative.slice(0, 8).map((p) => p.code).join(', ')}${sum.negative.length > 8 ? '…' : ''}`} />
              {file.read.missing.filter((c) => !c.need).map((c) => <Check1 key={c.col} ok={false} bad={`No ${c.col} column, so no ${c.what}.`} />)}
            </ul>
          </section>

          <section className="st-card st-step">
            <h2 className="st-h2"><span className="st-num-badge">4</span> What to count</h2>
            <fieldset className="st-radios">
              <legend className="st-label">Products</legend>
              {Object.entries(WHICH).map(([k, label]) => (
                <label key={k} className="st-radio">
                  <input type="radio" name="which" value={k} checked={which === k} onChange={() => setWhich(k)} />
                  <span>{label} <span className="st-muted">({fmtNum(scopeProducts(products, { which: k }).length)})</span></span>
                </label>
              ))}
            </fieldset>
            {allCats.length > 1 && (
              <div className="st-cats">
                <div className="st-cats-head">
                  <span className="st-label">Categories</span>
                  <button type="button" className="st-link" onClick={() => setCats(null)}>All</button>
                  <button type="button" className="st-link" onClick={() => setCats([])}>None</button>
                  <span className="st-muted st-small">A dry run on one category first is a good idea.</span>
                </div>
                <div className="st-chips">
                  {allCats.map((c) => (
                    <button key={c.name || '-'} type="button" className="st-chip" aria-pressed={catOn(c.name)} onClick={() => toggleCat(c.name)}>
                      {catOn(c.name) && <Check size={14} aria-hidden="true" />}{c.name || 'No category'} <span className="st-chip-n">{fmtNum(c.count)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="st-tiles">
              <Tile label="To count" value={fmtNum(sum.count)} note={`${fmtNum(sum.barcodes)} with a barcode`} strong />
              <Tile label="Their value at cost" value={fmtMoney(sum.value)} note={sum.noCost ? `${fmtNum(sum.noCost)} with stock have no cost in MoneyWorks` : 'Every one with stock has a cost'} />
            </div>
            {sum.doNotUse.length > 0 && (
              <Alert tone="warning" title={`${fmtNum(sum.doNotUse.length)} “do not use” ${sum.doNotUse.length === 1 ? 'product has' : 'products have'} stock`}>
                They’re counted like the rest: {sum.doNotUse.slice(0, 6).map((p) => p.code).join(', ')}{sum.doNotUse.length > 6 ? '…' : ''}
              </Alert>
            )}
          </section>

          <section className="st-card st-step">
            <h2 className="st-h2"><span className="st-num-badge">5</span> Areas and name</h2>
            <div className="st-two">
              <label className="field">
                <span className="field-label">Areas, one per line</span>
                <textarea className="input" rows={4} value={areasText} onChange={(e) => setAreasText(e.target.value)} placeholder={'Store room\nWorkshop shelves\nVan stock'} />
                <span className="st-muted st-small">Where counters pick from, so progress shows by area. {fmtNum(areas.length)} {areas.length === 1 ? 'area' : 'areas'}.</span>
              </label>
              <label className="field">
                <span className="field-label">Name</span>
                <input className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
              </label>
            </div>
          </section>

          {error && <Alert tone="critical" title={error} />}
          <div className="st-actions">
            <Button variant="ghost" iconLeft={<X size={18} />} onClick={() => { location.hash = '#/' }}>Cancel</Button>
            <Button size="lg" disabled={blocked || saving} onClick={save}>{saving ? 'Setting up…' : `Set up stock take of ${fmtNum(scoped.length)} products`}</Button>
          </div>
        </>
      )}
    </div>
  )
}

function Tile({ label, value, note, strong }) {
  return (
    <div className={`st-tile${strong ? ' strong' : ''}`}>
      <span className="st-tile-label">{label}</span>
      <span className="st-tile-value">{value}</span>
      {note && <span className="st-muted st-small">{note}</span>}
    </div>
  )
}

function Check1({ ok, good, bad }) {
  return (
    <li className={ok ? 'ok' : 'warn'}>
      {ok ? <Check size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
      <span>{ok ? good : bad}</span>
    </li>
  )
}
