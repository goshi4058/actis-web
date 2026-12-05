// TrACTIS: 手元での作業内容をブラウザ（IndexedDB）に残す
// localStorage は 5MB の上限に当たったことがあるので使わない。サーバーには送らない。

const DB_NAME = "tractis"
const STORE = "drafts"
const VERSION = 1

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("このブラウザでは作業内容を残せません"))
      return
    }
    const request = indexedDB.open(DB_NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run(mode, action) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const store = tx.objectStore(STORE)
    const request = action(store)
    tx.oncomplete = () => { db.close(); resolve(request?.result) }
    tx.onerror = () => { db.close(); reject(tx.error) }
  })
}

export function draftId(fileName, hash) {
  return `${fileName}#${hash}`
}

// draft = { id, fileName, hash, buffer(ArrayBuffer), stations, step, work(秒・番線・運用), updatedAt }
export function saveDraft(draft) {
  return run("readwrite", store => store.put({ ...draft, updatedAt: Date.now() }))
}

export function loadDraft(id) {
  return run("readonly", store => store.get(id))
}

export async function listDrafts() {
  const all = (await run("readonly", store => store.getAll())) || []
  return all
    .map(({ id, fileName, hash, step, updatedAt, stations, work }) => ({
      id, fileName, hash, step, updatedAt,
      opsCount: Object.values(work?.ops || {}).reduce((sum, list) => sum + (list?.length || 0), 0),
      confirmed: (stations || []).filter(station => station.status === "confirmed").length,
      stationCount: (stations || []).length,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export function deleteDraft(id) {
  return run("readwrite", store => store.delete(id))
}
