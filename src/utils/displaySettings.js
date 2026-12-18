// ダイヤごとの表示の設定（発車標の文面・スタフの文面・列車ごとのメモ）を保存する
import { ref, update } from "firebase/database"
import { auth, database } from "../firebase/config"

/**
 * field: "boardSettings" | "staffSettings" | "staffNotes/{キー}" など、datasets/{id} の下のパス
 * targets: 書き込むダイヤ（同じファイルの平日・休日などにまとめて入れるときは複数）
 * 共有URLを発行しているダイヤは、共有の写しにも同じ内容を入れる（共有ページでも同じ表示に）
 */
export async function saveDatasetField(targets, field, value) {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error("ログインしてください")
  const updates = {}
  for (const dataset of targets) {
    if (!dataset?.id) continue
    updates[`users/${uid}/datasets/${dataset.id}/${field}`] = value ?? null
  }
  await update(ref(database), updates)
  // 共有の写しは別に書く（失敗しても本体の保存は済んでいる）
  const shareUpdates = {}
  for (const dataset of targets) {
    if (dataset?.shareId) shareUpdates[`sharedDatasets/${dataset.shareId}/dataset/${field}`] = value ?? null
  }
  if (Object.keys(shareUpdates).length) {
    try {
      await update(ref(database), shareUpdates)
    } catch (error) {
      console.warn("共有ページの表示設定を更新できませんでした", error)
      return { shareFailed: true }
    }
  }
  return { shareFailed: false }
}
