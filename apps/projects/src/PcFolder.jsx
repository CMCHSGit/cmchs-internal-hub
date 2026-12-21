/* "Copy PC path" under a job's Project folder button: the folder's place in this person's synced SharePoint library, to
   paste into File Explorer. Built from the library's address (given once, kept in this browser: shared/pc-folder.js) and
   the SharePoint link the job already has. When the browser lets it, the folder is looked for first (pc-folder-check.js),
   so a folder that has moved, been renamed or isn't synced is said so instead of Explorer's error, and a library folder
   whose address has changed asks to be linked again. */

import { useEffect, useState } from 'react'
import { Copy, Monitor } from 'lucide-react'
import { Button } from '../../schedule/src/components/ui'
import { Modal, Field } from './ui.jsx'
import { cleanPcPath, folderInLibrary, forgetPcPath, joinPcPath, readPcPath, savePcPath, BASE_KEY } from '../../../shared/pc-folder.js'
import { canCheck, checkFolder, forgetLibrary, pickLibrary, savedLibrary } from '../../../shared/pc-folder-check.js'

const HOW = 'Open File Explorer and go to your SharePoint library folder (the one with the team’s folders in it). Click the address bar so the path turns into text, copy it, and paste it here.'

export default function PcFolder({ link, toast }) {
  const [base, setBase] = useState(() => readPcPath(BASE_KEY))
  const [setup, setSetup] = useState(null) // null, or the reason the setup is showing
  const found = folderInLibrary(link)

  async function copy() {
    if (!base) return setSetup('')
    if (found.error) return toast(found.why)
    const j = joinPcPath(base, found.rel)
    if (j.error) return toast(`Can’t make a path from this: ${j.error}`)
    // The copy first, while the click still counts for the browser; looking for the folder can take a prompt.
    const wrote = navigator.clipboard?.writeText(j.path)
    try { await wrote } catch { return toast('The browser wouldn’t copy. Allow clipboard access for this site and try again.') }
    const r = canCheck() ? await checkFolder(found.rel) : { state: 'unlinked' }
    if (r.state === 'library-gone') { setSetup('The folder you linked isn’t there any more. It may have been moved or renamed, or OneDrive may have been set up again. Check the path below and link the folder again.'); return }
    if (r.state === 'missing') return toast(`Copied, but “${r.at}” isn’t in your SharePoint folder on this PC. It may not be synced yet, or it was moved or renamed. The green Project folder button opens it on the web.`)
    toast(`Copied. In File Explorer press Ctrl+L, paste and press Enter.${j.long ? ' This path is very long, so Windows may refuse to open it.' : ''}`)
  }

  return (
    <>
      <div className="pt-pc-row">
        <Button size="sm" variant="secondary" iconLeft={<Copy size={15} />} onClick={copy}
          title={found.error ? found.why : base ? 'Copy where this folder is on your PC, to paste into File Explorer' : 'Tell the hub where your SharePoint folder is on this PC, once'}>
          {base ? 'Copy PC path' : 'Set up PC path'}
        </Button>
        {base && <button type="button" className="pt-linkbtn text-sm" onClick={() => setSetup('')}>Change PC folder</button>}
        {base && found.error && <span className="text-sm text-muted">{found.why}</span>}
      </div>
      {setup !== null && <PcFolderSetup why={setup} onClose={(saved) => { setSetup(null); if (saved !== undefined) setBase(readPcPath(BASE_KEY)) }} />}
    </>
  )
}

function PcFolderSetup({ why, onClose }) {
  const [text, setText] = useState(() => readPcPath(BASE_KEY))
  const [error, setError] = useState('')
  const [linked, setLinked] = useState(null) // { name, matches } once the library folder has been picked, or the one saved
  const [busy, setBusy] = useState(false)
  useEffect(() => { savedLibrary().then(h => { if (h) setLinked({ name: h.name, matches: true, saved: true }) }) }, [])

  function save(e) {
    e.preventDefault()
    const r = savePcPath(text, BASE_KEY)
    if (r.error) return setError(r.error)
    onClose(true)
  }
  async function link() {
    const c = cleanPcPath(text)
    if (c.error) return setError('Paste the path first, then pick the same folder.')
    setError(''); setBusy(true)
    try { setLinked(await pickLibrary(c.path)) } catch (e) { if (e.name !== 'AbortError') setError(`The browser couldn’t open that folder: ${e.message}`) } finally { setBusy(false) }
  }
  async function forget() { forgetPcPath(BASE_KEY); await forgetLibrary(); onClose(true) }

  return (
    <Modal title="Your SharePoint folder on this PC" description="Given once. It stays in this browser and isn’t sent anywhere." onClose={() => onClose()} width={600}>
      <form className="pt-stack" onSubmit={save}>
        {why && <p className="pt-pc-why">{why}</p>}
        <p className="text-sm">{HOW}</p>
        <Field label="Path to the library folder" hint="For example C:\Users\you\Cass Medical Limited\Cass & CHS SharePoint - Documents">
          <input className="input" value={text} onChange={(e) => { setText(e.target.value); setError('') }} placeholder="C:\Users\…" spellCheck={false} autoComplete="off" />
        </Field>
        {error && <p className="pt-pc-error" role="alert">{error}</p>}
        {canCheck() && (
          <div className="pt-pc-check">
            <p className="text-sm text-muted">Optional, Chrome and Edge: pick that same folder here as well, and the hub can tell you when a job’s folder isn’t on this PC, or when this folder has moved. The Test Bench uses it too, to find a customer’s folder. It only looks at folder names.</p>
            <Button size="sm" variant="secondary" onClick={link} disabled={busy}>{linked ? 'Pick the folder again' : 'Pick the folder'}</Button>
            {linked && !linked.matches && <p className="pt-pc-error">You picked “{linked.name}”, but the path ends in a different folder name. Check they are the same folder.</p>}
            {linked && linked.matches && <p className="text-sm">Checking is on for “{linked.name}”.</p>}
          </div>
        )}
        <div className="pt-addrow">
          <Button variant="ghost" onClick={forget}>Forget it</Button>
          <span className="pt-grow" />
          <Button variant="ghost" onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" iconLeft={<Monitor size={15} />}>Save</Button>
        </div>
      </form>
    </Modal>
  )
}
