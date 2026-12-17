/* Saving a patient's edited details (patient.js) on the person's own computer, never anywhere else:

   1. straight into the patient's folder, when the browser handed the folder over (Chrome and Edge, files.js); the
      browser asks once whether the page may save there;
   2. otherwise a Save As dialog (Chrome and Edge), where the person picks the patient's folder;
   3. otherwise a download, which the person moves into the patient's folder.

   When the folder is opened again, the file is found there and the edits come back. */
import { DETAILS_FILE } from './patient.js'
import { download } from './format.js'

async function writeTo(fileHandle, text) {
  const w = await fileHandle.createWritable()
  await w.write(text)
  await w.close()
}

/**
 * Saves the details file. Returns `{ how }`: 'folder' (saved in the patient's folder), 'picker' (saved where the person
 * chose, `name` given), 'download', or 'cancelled'.
 */
export async function saveDetailsFile(text, dirHandle) {
  if (dirHandle && typeof dirHandle.getFileHandle === 'function') {
    try {
      const mode = { mode: 'readwrite' }
      let ok = (await dirHandle.queryPermission?.(mode)) === 'granted'
      if (!ok) ok = (await dirHandle.requestPermission?.(mode)) === 'granted'
      if (ok) {
        await writeTo(await dirHandle.getFileHandle(DETAILS_FILE, { create: true }), text)
        return { how: 'folder' }
      }
    } catch (e) {
      if (e?.name === 'AbortError') return { how: 'cancelled' }
      // a read-only stick or a folder the browser won't write to: fall through to Save As
    }
  }
  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    try {
      const fh = await window.showSaveFilePicker({
        id: 'umec12-details', suggestedName: DETAILS_FILE, ...(dirHandle ? { startIn: dirHandle } : {}),
        types: [{ description: 'Edited patient details', accept: { 'application/json': ['.json'] } }],
      })
      await writeTo(fh, text)
      return { how: 'picker', name: fh.name }
    } catch (e) {
      if (e?.name === 'AbortError') return { how: 'cancelled' }
    }
  }
  download(DETAILS_FILE, text, 'application/json', false)
  return { how: 'download' }
}
