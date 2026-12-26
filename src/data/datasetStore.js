import { equalTo, get, orderByChild, query, ref, update } from "firebase/database"
import { database } from "../firebase/config"
import { dropUnused, isPacked, unpackTrain, unpackTrains } from "./trainCodec"
import { isValidKey } from "../utils/trainId"

// ダイヤ（データセット）単位の読み込みと、通信量を減らすための仕組み
//
// - 列車（users/{uid}/trains）と路線（users/{uid}/lines）は、選択中のダイヤの分だけを
//   datasetId で絞って読む（database.rules.json の ".indexOn": ["datasetId"] が必要。
//   索引がまだ無いときも結果は同じで、Firebase が全件を送ってから絞るだけ）
// - 一度読んだものはページを移動しても使い回す。アップロード・上書き・削除のあとは clearDatasetCache()
// - ダイヤ本体の files（OUD2 の解析結果）には列車の一覧が丸ごと入っていて、users/{uid}/trains と重複していた。
//   今後は保存しない（slimFiles）。既存のダイヤからは ensureSlimDatasets() で一度だけ取り除く

const cache = new Map()

function clone(value) {
  if (value === null || value === undefined) return value
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value))
}

// サーバーにある形のまま読む（使い回しの元。書き換えないこと）
async function readRaw(uid, node, datasetId) {
  const key = `${uid}|${node}|${datasetId}`
  if (!cache.has(key)) {
    const promise = get(query(ref(database, `users/${uid}/${node}`), orderByChild("datasetId"), equalTo(datasetId)))
      .then(snapshot => (snapshot.exists() ? snapshot.val() : {}))
      .catch(error => {
        cache.delete(key)
        throw error
      })
    cache.set(key, promise)
  }
  return cache.get(key)
}

const hasPacked = trains => Object.values(trains || {}).some(isPacked)

// node: "trains" | "lines"。返り値は { [id]: value }（呼び出し側で書き換えても大丈夫なように毎回コピー）
// 短い形で保存した列車は、路線と合わせて画面で使う形に戻す（trainCodec.js）
export async function readDatasetNode(uid, node, datasetId) {
  if (!uid || !datasetId) return {}
  const value = clone(await readRaw(uid, node, datasetId))
  if (node !== "trains" || !hasPacked(value)) return value
  return unpackTrains(value, clone(await readRaw(uid, "lines", datasetId)))
}

// 共有の写しを作るときなど、保存する形のまま欲しいとき（使わない項目だけ除く）
export async function readTrainsForCopy(uid, datasetId) {
  if (!uid || !datasetId) return {}
  const value = clone(await readRaw(uid, "trains", datasetId))
  return Object.fromEntries(Object.entries(value).map(([id, train]) => [id, dropUnused(train)]))
}

// 列車1本を読む。なければ null
export async function readTrain(uid, trainId) {
  if (!uid || !isValidKey(trainId)) return null
  const snapshot = await get(ref(database, `users/${uid}/trains/${trainId}`))
  const train = snapshot.exists() ? snapshot.val() : null
  if (!isPacked(train)) return train
  const line = await get(ref(database, `users/${uid}/lines/${train.line}`))
  return unpackTrain(train, { [train.line]: line.val() })
}

// ダイヤが選ばれていないとき: 列車（路線）を全部読む
async function readAll(uid, node) {
  const snapshot = await get(ref(database, `users/${uid}/${node}`))
  const value = snapshot.exists() ? snapshot.val() : null
  if (node !== "trains" || !hasPacked(value)) return value
  const lines = await get(ref(database, `users/${uid}/lines`))
  return unpackTrains(value, lines.val())
}

// datasetId を省くとすべて消す
export function clearDatasetCache(datasetId) {
  if (!datasetId) {
    cache.clear()
    return
  }
  ;[...cache.keys()].forEach(key => {
    if (key.endsWith(`|${datasetId}`)) cache.delete(key)
  })
}

// files から列車の一覧（trains）を除く。ほかの項目（ファイル名・駅・種別・ダイヤ名など）は残す
export function slimFiles(files) {
  return (Array.isArray(files) ? files : []).map(file => {
    if (!file || typeof file !== "object") return file
    const rest = { ...file }
    delete rest.trains
    return rest
  })
}

// 既存のダイヤの files から列車の一覧を取り除く（ユーザーごとに一度だけ。済んだら migrations/slimFiles に記録）
const migrations = new Map()

export function ensureSlimDatasets(uid) {
  if (!uid) return Promise.resolve()
  if (!migrations.has(uid)) {
    migrations.set(
      uid,
      runSlimMigration(uid).catch(error => {
        migrations.delete(uid)
        console.warn("ACTIS: ダイヤの軽量化に失敗しました（次回また試します）", error)
      })
    )
  }
  return migrations.get(uid)
}

async function runSlimMigration(uid) {
  const flag = await get(ref(database, `users/${uid}/migrations/slimFiles`))
  if (flag.exists()) return

  // ここだけは従来どおり全部を読む（一度きり）
  const snapshot = await get(ref(database, `users/${uid}/datasets`))
  const datasets = snapshot.exists() ? snapshot.val() || {} : {}
  const updates = {}
  const shareUpdates = {}

  Object.entries(datasets).forEach(([datasetId, dataset]) => {
    Object.entries(dataset?.files || {}).forEach(([index, file]) => {
      if (!file || typeof file !== "object" || file.trains === undefined) return
      updates[`users/${uid}/datasets/${datasetId}/files/${index}/trains`] = null
      if (dataset.shareId) {
        shareUpdates[dataset.shareId] = shareUpdates[dataset.shareId] || {}
        shareUpdates[dataset.shareId][`sharedDatasets/${dataset.shareId}/dataset/files/${index}/trains`] = null
      }
    })
  })

  updates[`users/${uid}/migrations/slimFiles`] = Date.now()
  await update(ref(database), updates)

  // 共有ページの写しも同じように軽くする。共有ごとに別々に書く
  // （停止済みなどで書けない共有があっても、ほかの共有と本体には影響させない）
  await Promise.all(
    Object.entries(shareUpdates).map(([shareId, paths]) =>
      update(ref(database), paths).catch(error => console.warn(`ACTIS: 共有ダイヤ ${shareId} の軽量化に失敗しました`, error))
    )
  )
}

// get() の代わりに使える形（exists()・val()）。datasetId が無いときは従来どおり全部読む
export async function readDatasetSnapshot(uid, node, datasetId) {
  const value = (datasetId ? await readDatasetNode(uid, node, datasetId) : await readAll(uid, node)) || {}
  const exists = Object.keys(value).length > 0
  return { exists: () => exists, val: () => (exists ? value : null) }
}
