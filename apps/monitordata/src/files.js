/* What a person chose or dropped, as `{ file, path }` items (path relative to the
   chosen folder, with "/"), and reading those files' bytes. The same approach as
   the Log Reader's folder.js; everything stays in this browser tab. */

export const itemsFromInput = (fileList) => [...fileList].map(f => ({ file: f, path: f.webkitRelativePath || f.name }))

const readBatch = (reader) => new Promise((res, rej) => reader.readEntries(res, rej))
const fileOf = (entry) => new Promise((res, rej) => entry.file(res, rej))
const SKIP_DIR = /(^|\/)(node_modules|\.git|\$RECYCLE\.BIN|System Volume Information)(\/|$)/i

/** Items from a drop (files and/or folders). Must be called inside the drop event, before any await. */
export function itemsFromDrop(dataTransfer) {
  const entries = []
  for (const it of dataTransfer.items || []) {
    const e = it.kind === 'file' && it.webkitGetAsEntry ? it.webkitGetAsEntry() : null
    if (e) entries.push(e)
  }
  if (!entries.length) return Promise.resolve(itemsFromInput(dataTransfer.files || []))
  return (async () => {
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
    return out
  })()
}

/** Bytes of an item, whole or a slice. */
export async function readItem(it, start, end) {
  const blob = start == null ? it.file : it.file.slice(start, end)
  return new Uint8Array(await blob.arrayBuffer())
}
