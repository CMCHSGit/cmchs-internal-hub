// Each person's header toolbar: which tabs show, in what order, which are in folders, whether the search and
// the account are just icons. See toolbar-ops.js for the shape. Saved on their own record
// (users/{uid}.toolbarLayout) so it follows them to every device, and kept in this browser too so it shows at once
// and still works if the save is refused (until the Firestore rules that allow it are published).
// Nobody else sees it: it is only ever read back for the signed-in person.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight, Boxes, CalendarDays, ClipboardList, FolderKanban, Home as HomeIcon, Inbox, Mail, Users, Wrench } from 'lucide-react'
import { tools } from './tools.js'
import { cleanLayout, defaultLayout } from './toolbar-ops.js'

// The hub's own tabs, in the order everyone starts with. [id, label, address, icon]
export const NAV = [['home', 'Home', '/#/', HomeIcon], ['schedule', 'Schedule', '/schedule/', CalendarDays], ['people', 'People', '/#/people', Users], ['asks', 'Asks', '/asks/', Inbox], ['transfer', 'Transfer', '/transfer/', ArrowLeftRight], ['projects', 'Projects', '/projects/', FolderKanban], ['service', 'Service', '', Wrench], ['equipment', 'Demo', '/equipment/', Boxes], ['manage', 'Manage', '/#/manage', ClipboardList], ['enquiries', 'Enquiries', '/#/enquiries', Mail]]

// A tool that already has a tab of its own isn't offered twice.
const HAS_TAB = ['schedule', 'demo', 'asks', 'projects', 'transfer']

/** Everything that can go on the toolbar: the tabs, then every other tool in tools.json. */
export const CATALOGUE = [
  ...NAV.map(([id, label, href, Glyph]) => ({ id, label, href, Glyph })),
  ...tools.filter(t => !HAS_TAB.includes(t.id)).map(t => ({ id: t.id, label: t.short || t.name, href: t.link, icon: t.icon, tab: t.opens === 'tab' })),
]
export const byId = new Map(CATALOGUE.map(e => [e.id, e]))
const KNOWN = new Set(byId.keys())

export const DEFAULT_LAYOUT = defaultLayout(NAV.map(([id]) => id))
export const clean = raw => cleanLayout(raw, KNOWN)

/** Whether an entry can show for this person (the Enquiries tab is for the enquiry team only). */
export const available = (id, { enquiries = false } = {}) => byId.has(id) && (id !== 'enquiries' || enquiries)

const localKey = uid => 'hub:toolbar:' + uid
const syncedKey = uid => 'hub:toolbar-synced:' + uid

function readLocal(uid) {
  try { const v = JSON.parse(localStorage.getItem(localKey(uid)) || 'null'); return v ? clean(v) : null } catch { return null }
}
function writeLocal(uid, layout) {
  try { localStorage.setItem(localKey(uid), JSON.stringify(layout)) } catch { /* private window: it just won't be kept here */ }
}
function clearLocal(uid) { try { localStorage.removeItem(localKey(uid)); sessionStorage.removeItem(syncedKey(uid)) } catch { /* nothing to clear */ } }

async function userDoc(uid) {
  const [{ getApp }, fs] = await Promise.all([import('firebase/app'), import('firebase/firestore')])
  const db = (await import('../../../shared/firestore.js')).firestore(getApp())
  return { fs, ref: fs.doc(db, 'users', uid) }
}

/**
 * The person's toolbar: [layout, save, reset]. save/reset resolve to '' or a message when it couldn't be kept
 * on their record (it is still kept in this browser).
 * The record is read once per browser tab session, not on every page, to keep reads down.
 */
export function useToolbarLayout(uid) {
  const [layout, setLayout] = useState(() => (uid && readLocal(uid)) || DEFAULT_LAYOUT)

  useEffect(() => {
    if (!uid) return undefined
    try { if (sessionStorage.getItem(syncedKey(uid))) return undefined } catch { /* read it then */ }
    let off = false
    userDoc(uid).then(({ fs, ref }) => fs.getDoc(ref)).then(snap => {
      try { sessionStorage.setItem(syncedKey(uid), '1') } catch { /* it will read again next page */ }
      const remote = snap.data()?.toolbarLayout
      if (off || !remote || !Array.isArray(remote.items)) return
      const next = clean(remote)
      setLayout(next); writeLocal(uid, next)
    }).catch(() => { /* signed out or no sign-in configured: keep what this browser has */ })
    return () => { off = true }
  }, [uid])

  const save = useCallback(async next => {
    const c = clean(next)
    setLayout(c); writeLocal(uid, c)
    try {
      const { fs, ref } = await userDoc(uid)
      await fs.updateDoc(ref, { toolbarLayout: c })
      return ''
    } catch (e) {
      return e?.code === 'permission-denied'
        ? 'Saved on this device only: saving to your account needs a rules change that isn’t published yet.'
        : 'Saved on this device only: ' + (e?.message || 'couldn’t reach your account.')
    }
  }, [uid])

  const reset = useCallback(async () => {
    clearLocal(uid); setLayout(DEFAULT_LAYOUT)
    try {
      const { fs, ref } = await userDoc(uid)
      await fs.updateDoc(ref, { toolbarLayout: fs.deleteField() })
      return ''
    } catch (e) { return e?.code === 'permission-denied' ? 'Reset on this device only (rules not published yet).' : '' }
  }, [uid])

  return [layout, save, reset]
}
