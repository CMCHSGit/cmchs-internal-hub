// The header toolbar's layout and what dragging does to it. Pure, so it is tested (tests/toolbar.test.mjs);
// toolbar-layout.js knows which entries exist and keeps the choice, Toolbar.jsx draws it.
//
// A layout is { items, search, account }:
//   items    the toolbar in order. An entry is an id ("asks", "testbench") or a folder { folder: "Name", items: [ids] }.
//   search   'box' (the search box) or 'icon' (just the magnifier).
//   account  'full' (name and address) or 'icon' (just the circle with your initials).
// Folders hold ids only (no folder in a folder), and the Service menu ('service') stays at the top level: it is
// already a menu of its own.

export const MAX_ENTRIES = 40
export const MAX_FOLDER_NAME = 24
export const DEFAULT_FOLDER = 'Folder'
export const STAYS_OUT = ['service'] // can't go in a folder, and can't be a folder's neighbour in a drop "into"

export const isFolder = e => !!e && typeof e === 'object' && Array.isArray(e.items)

/** The same list, copied, so a change never touches what is on screen. */
export const clone = items => items.map(e => (isFolder(e) ? { ...e, items: [...e.items] } : e))

export const defaultLayout = defaults => ({ items: [...defaults], search: 'box', account: 'full' })

/** Only what is valid: known ids once each, folders with a name and something in them, at most MAX_ENTRIES in all. */
export function cleanLayout(raw, known) {
  const seen = new Set()
  const take = id => (typeof id === 'string' && known.has(id) && !seen.has(id) ? (seen.add(id), id) : null)
  const items = []
  for (const e of Array.isArray(raw?.items) ? raw.items : []) {
    if (typeof e === 'string') { const id = take(e); if (id) items.push(id) }
    else if (isFolder(e)) {
      const kids = e.items.map(take).filter(id => id && !STAYS_OUT.includes(id))
      const name = String(e.folder ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FOLDER_NAME) || DEFAULT_FOLDER
      if (kids.length > 1) items.push({ folder: name, items: kids })
      else if (kids.length === 1) items.push(kids[0]) // a folder of one is just that tool
    }
  }
  return { items: items.slice(0, MAX_ENTRIES), search: raw?.search === 'icon' ? 'icon' : 'box', account: raw?.account === 'icon' ? 'icon' : 'full' }
}

/** Every id on the toolbar, folders included. */
export const idsIn = items => items.flatMap(e => (isFolder(e) ? e.items : [e]))

/** A folder of one becomes that tool, an empty folder goes. */
function tidy(items) {
  const out = []
  for (const e of items) {
    if (!isFolder(e)) out.push(e)
    else if (e.items.length > 1) out.push(e)
    else if (e.items.length === 1) out.push(e.items[0])
  }
  return out
}

/**
 * Something dropped on the toolbar.
 *   from     { i } a top-level entry, or { i, j } the j-th tool of the folder at i
 *   toIndex  the top-level entry it was dropped on
 *   zone     'before' / 'after' that entry (reorder), or 'into' it: onto a folder adds to it, onto a tool makes a folder of the two
 * A folder can't go into a folder, and neither can the Service menu: those become a reorder.
 */
export function applyDrop(items, from, toIndex, zone) {
  const list = clone(items)
  const entry = from.j == null ? list[from.i] : list[from.i]?.items[from.j]
  const target = list[toIndex]
  if (entry === undefined || target === undefined) return items
  if (entry === target) return items
  let z = zone
  if (z === 'into' && (isFolder(entry) || STAYS_OUT.includes(entry) || STAYS_OUT.includes(target))) z = 'before'

  if (from.j == null) list.splice(from.i, 1)
  else list[from.i].items.splice(from.j, 1)

  const at = list.indexOf(target)
  if (z === 'into') {
    if (isFolder(target)) { if (!target.items.includes(entry)) target.items.push(entry) }
    // The two keep the order they had on the toolbar (a tool taken out of a folder goes second).
    else list[at] = { folder: DEFAULT_FOLDER, items: from.j == null && from.i < toIndex ? [entry, target] : [target, entry] }
  } else {
    list.splice(z === 'after' ? at + 1 : at, 0, entry)
  }
  return tidy(list)
}

/** Takes one tool out of the toolbar, from the top level or from a folder. */
export function removeAt(items, ref) {
  const list = clone(items)
  if (ref.j == null) list.splice(ref.i, 1)
  else list[ref.i].items.splice(ref.j, 1)
  return tidy(list)
}

/** Puts a tool on the toolbar's end (or does nothing if it is already there somewhere). */
export function addId(items, id) {
  return idsIn(items).includes(id) || items.length >= MAX_ENTRIES ? items : [...items, id]
}

/** A folder's tools back on the toolbar, where the folder was. */
export function ungroup(items, i) {
  const list = clone(items)
  const f = list[i]
  if (!isFolder(f)) return items
  list.splice(i, 1, ...f.items)
  return list
}

export function renameFolder(items, i, name) {
  const list = clone(items)
  if (isFolder(list[i])) list[i].folder = String(name).replace(/\s+/g, ' ').slice(0, MAX_FOLDER_NAME)
  return list
}

/** Moves the tool or folder at top-level `i` one place left (-1) or right (+1); in a folder, within it when `j` is given. */
export function nudge(items, ref, by) {
  const list = clone(items)
  if (ref.j == null) {
    const to = ref.i + by
    if (to < 0 || to >= list.length) return items
    list.splice(to, 0, list.splice(ref.i, 1)[0])
  } else {
    const kids = list[ref.i].items, to = ref.j + by
    if (to < 0 || to >= kids.length) return items
    kids.splice(to, 0, kids.splice(ref.j, 1)[0])
  }
  return list
}

/** Takes one tool out of its folder and puts it on the toolbar just after the folder (the keyboard way of dragging it out). */
export function takeOut(items, ref) {
  const list = clone(items)
  const f = list[ref.i]
  if (!isFolder(f) || ref.j == null) return items
  const [id] = f.items.splice(ref.j, 1)
  list.splice(ref.i + 1, 0, id)
  return tidy(list)
}

/** Whether a layout is the plain default (so it need not be saved). */
export const sameLayout = (a, b) => JSON.stringify(a) === JSON.stringify(b)
