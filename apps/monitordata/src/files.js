/* What a person chose or dropped, as `{ file, path }` items (path relative to the
   chosen folder, with "/"), and reading those files' bytes. The same approach as
   the Log Reader's folder.js; everything stays in this browser tab.

   Where the browser hands over the folder itself (Chrome and Edge: "Open folder", or a dropped folder), each
   folder's handle is kept in `dirs` (path → handle) so edited details can be saved back into the patient's folder
   (save.js). Elsewhere `dirs` is empty and saving offers a Save As or a download instead. */

export const itemsFromInput = (fileList) => [...fileList].map(f => ({ file: f, path: f.webkitRelativePath || f.name }))

const readBatch = (reader) => new Promise((res, rej) => reader.readEntries(res, rej))
const fileOf = (entry) => new Promise((res, rej) => entry.file(res, rej))
const SKIP_DIR = /(^|\/)(node_modules|\.git|\$RECYCLE\.BIN|System Volume Information)(\/|$)/i

/** Items from a folder handle (showDirectoryPicker or a drop), with every folder's handle: `{ items, dirs }`. */
export async function itemsFromHandle(root) {
  const items = [], dirs = new Map()
  const walk = async (h, path) => {
    dirs.set(path, h)
    for await (const [name, child] of h.entries()) {
      if (child.kind === 'file') items.push({ file: await child.getFile(), path: `${path}/${name}` })
      else if (!SKIP_DIR.test(`${path}/${name}`)) await walk(child, `${path}/${name}`)
    }
  }
  await walk(root, root.name)
  return { items, dirs }
}

/** Items from a drop (files and/or folders): `{ items, dirs, root }` (`root`: the folder's handle when one folder was dropped). Must be called inside the drop event, before any await. */
export function itemsFromDrop(dataTransfer) {
  const list = [...(dataTransfer.items || [])].filter(it => it.kind === 'file')
  // Both are asked for now, while the drop is still live; the handles are used if the browser gives them for everything.
  const handles = list.map(it => (typeof it.getAsFileSystemHandle === 'function' ? it.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)))
  const entries = list.map(it => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean)
  const plain = [...(dataTransfer.files || [])]
  return (async () => {
    const hs = await Promise.all(handles)
    if (hs.length && hs.every(Boolean)) {
      try {
        const items = [], dirs = new Map()
        const root = hs.length === 1 && hs[0].kind === 'directory' ? hs[0] : null // one folder: it can be read again (Refresh)
        for (const h of hs) {
          if (h.kind === 'file') { items.push({ file: await h.getFile(), path: h.name }); continue }
          const r = await itemsFromHandle(h)
          items.push(...r.items)
          r.dirs.forEach((v, k) => dirs.set(k, v))
        }
        return { items, dirs, root }
      } catch { /* a folder the browser won't open this way: read it the older way below */ }
    }
    if (!entries.length) return { items: itemsFromInput(plain), dirs: new Map() }
    const out = []
    const walk = async (entry, prefix) => {
      if (entry.isFile) out.push({ file: await fileOf(entry), path: prefix + entry.name })
      else if (entry.isDirectory && !SKIP_DIR.test(prefix + entry.name)) {
        const reader = entry.createReader()
        for (;;) {
          const batch = await readBatch(reader)
          if (!batch.length) break
          for (const child of batch) await walk(child, prefix + entry.name + '/')
        }
      }
    }
    for (const e of entries) await walk(e, '')
    return { items: out, dirs: new Map() }
  })()
}

/** Bytes of an item, whole or a slice. */
export async function readItem(it, start, end) {
  const blob = start == null ? it.file : it.file.slice(start, end)
  return new Uint8Array(await blob.arrayBuffer())
}

/** Text of an item (a saved details file). */
export const readText = async (it) => (it.file ? it.file.text() : new TextDecoder().decode(it.bytes))
