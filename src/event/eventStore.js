import { get, ref, serverTimestamp, set, update } from "firebase/database"
import { database } from "../firebase/config"
import { readDatasetNode, slimFiles } from "../data/datasetStore"
import { clampDia } from "./eventClock"

// 運転会の保存先
// - sessions/{id}/meta        開催の内容（題名・予定・ダイヤの時間帯・主催者）。だれでも読める
// - sessions/{id}/clock       共通の時計。主催者と指令が書く
// - sessions/{id}/dispatchers 指令 { uid: true }。主催者が書く
// - sessionData/{id}          開催を作ったときのダイヤの写し（共有ダイヤと同じ形）
// - users/{uid}/events/{id}   自分が主催する運転会の一覧
//
// ダイヤは写しなので、元のダイヤを直しても開催中の運転会は変わらない（取り込み直しは主催者が選ぶ）

// 参加者に見せる必要のないダイヤの項目
const PRIVATE_KEYS = ["id", "shareId", "sharedAt", "supplement", "rosterAuto", "crewRosters"]

function newEventId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, "")
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("")
}

async function snapshotDataset(uid, datasetId) {
  const [snapshot, trains, lines] = await Promise.all([
    get(ref(database, `users/${uid}/datasets/${datasetId}`)),
    readDatasetNode(uid, "trains", datasetId),
    readDatasetNode(uid, "lines", datasetId),
  ])
  if (!snapshot.exists()) throw new Error("元のダイヤが見つかりません。")
  const source = snapshot.val()
  const dataset = { ...source, files: slimFiles(source.files), sourceDatasetId: datasetId }
  PRIVATE_KEYS.forEach(key => { delete dataset[key] })
  return { dataset, trains, lines, crewRosters: source.crewRosters || null }
}

export async function createEvent({ user, title, plannedAt, diaStart, diaEnd, clockMode, dataset, datasetName }) {
  const id = newEventId()
  const data = await snapshotDataset(user.uid, dataset.id)
  const summary = { title, plannedAt: plannedAt || null, datasetName }
  await update(ref(database), {
    [`sessions/${id}/meta`]: {
      ...summary,
      diaStart: clampDia(diaStart),
      diaEnd: clampDia(diaEnd),
      clockMode,
      ownerUid: user.uid,
      sourceDatasetId: dataset.id,
      createdAt: serverTimestamp(),
      dataAt: serverTimestamp(),
    },
    [`sessions/${id}/clock`]: { state: "ready", diaSec: clampDia(diaStart), at: serverTimestamp() },
    [`sessionData/${id}`]: data,
    [`users/${user.uid}/events/${id}`]: { ...summary, createdAt: serverTimestamp() },
  })
  return id
}

export function writeClock(eventId, state, diaSec) {
  return set(ref(database, `sessions/${eventId}/clock`), {
    state,
    diaSec: clampDia(diaSec),
    at: serverTimestamp(),
  })
}

// 時計の種類（"dia" ダイヤの時刻から始める / "real" 現実の時刻）。変えられるのは主催者だけ
export function writeClockMode(eventId, clockMode) {
  return set(ref(database, `sessions/${eventId}/meta/clockMode`), clockMode)
}

export async function refreshEventData(eventId, meta) {
  const data = await snapshotDataset(meta.ownerUid, meta.sourceDatasetId)
  await update(ref(database), {
    [`sessionData/${eventId}`]: data,
    [`sessions/${eventId}/meta/dataAt`]: serverTimestamp(),
  })
}

export function deleteEvent(uid, eventId) {
  return update(ref(database), {
    [`sessions/${eventId}`]: null,
    [`sessionData/${eventId}`]: null,
    [`users/${uid}/events/${eventId}`]: null,
  })
}
