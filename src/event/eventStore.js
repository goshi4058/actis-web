import { get, ref, serverTimestamp, set, update } from "firebase/database"
import { database } from "../firebase/config"
import { readDatasetNode, readTrainsForCopy, slimFiles } from "../data/datasetStore"
import { clampDia } from "./eventClock"

// 運転会の保存先
// - sessions/{id}/meta        開催の内容（題名・予定・ダイヤの時間帯・主催者）。だれでも読める
// - sessions/{id}/clock       共通の時計。主催者と指令が書く
// - sessions/{id}/dispatchers 指令 { uid: true }。主催者が書く
// - sessions/{id}/applications/{uid} 参加の申請。読めるのは本人・主催者・指令だけ
// - sessions/{id}/assignments/{行路ID} 担当者 { uid, name, rosterName, at }。参加者が読める
// - sessionData/{id}          開催を作ったときのダイヤの写し（共有ダイヤと同じ形）
// - users/{uid}/events/{id}   自分が主催する運転会の一覧（seenAt: 申請のお知らせを見た時刻）
// - users/{uid}/joinedEvents/{id} 自分が参加を申請した運転会の一覧（お知らせの既読も）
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
    readTrainsForCopy(uid, datasetId), // 保存する形のまま写す（読むときに ShareContext が戻す）
    readDatasetNode(uid, "lines", datasetId),
  ])
  if (!snapshot.exists()) throw new Error("元のダイヤが見つかりません。")
  const source = snapshot.val()
  const dataset = { ...source, files: slimFiles(source.files), sourceDatasetId: datasetId }
  PRIVATE_KEYS.forEach(key => { delete dataset[key] })
  return { dataset, trains, lines, crewRosters: source.crewRosters || null }
}

export async function createEvent({ user, title, plannedAt, diaStart, diaEnd, clockMode, methods, dataset, datasetName }) {
  const id = newEventId()
  const data = await snapshotDataset(user.uid, dataset.id)
  const summary = { title, plannedAt: plannedAt || null, datasetName }
  await update(ref(database), {
    [`sessions/${id}/meta`]: {
      ...summary,
      diaStart: clampDia(diaStart),
      diaEnd: clampDia(diaEnd),
      clockMode,
      methods,
      recruit: { open: true, closeAt: null },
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

// ---- 参加の受付と行路の割り当て ----

export function writeMethods(eventId, methods) {
  return set(ref(database, `sessions/${eventId}/meta/methods`), methods)
}

// recruit = { open, closeAt（締切、ミリ秒。なければ null） }
export function writeRecruit(eventId, recruit) {
  return set(ref(database, `sessions/${eventId}/meta/recruit`), recruit)
}

// 参加の申請（変更も同じ）。previous は今の申請（辞退したものは新しい申請として扱う）
export async function submitApplication({ eventId, meta, uid, form, previous }) {
  const again = previous && !previous.withdrawn
  await update(ref(database), {
    [`sessions/${eventId}/applications/${uid}`]: {
      ...form,
      at: again ? previous.at : serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    [`users/${uid}/joinedEvents/${eventId}/title`]: meta.title,
    [`users/${uid}/joinedEvents/${eventId}/plannedAt`]: meta.plannedAt || null,
    [`users/${uid}/joinedEvents/${eventId}/at`]: serverTimestamp(),
    [`users/${uid}/joinedEvents/${eventId}/notice`]: again ? "changed" : "received",
  })
}

// 辞退。担当していた行路も空ける。主催者にわかるよう、名前だけ残す
export function withdrawApplication({ eventId, uid, application, rosterIds }) {
  return update(ref(database), {
    [`sessions/${eventId}/applications/${uid}`]: {
      name: application.name,
      at: application.at,
      updatedAt: serverTimestamp(),
      withdrawn: true,
    },
    ...Object.fromEntries(rosterIds.map(id => [`sessions/${eventId}/assignments/${id}`, null])),
    [`users/${uid}/joinedEvents/${eventId}`]: null,
  })
}

const assignmentOf = (uid, name, rosterName) => ({ uid, name, rosterName, at: serverTimestamp() })

// 参加者が自分で行路を選ぶ（前に選んだ行路は空ける）。先に選ばれていたらルールで断られる
export function chooseRoster({ eventId, uid, name, roster, previousIds }) {
  return update(ref(database), {
    ...Object.fromEntries(previousIds.map(id => [`sessions/${eventId}/assignments/${id}`, null])),
    [`sessions/${eventId}/assignments/${roster.id}`]: assignmentOf(uid, name, roster.name),
    // 自分で選んだので、担当のお知らせは出さない
    [`users/${uid}/joinedEvents/${eventId}/seen`]: assignedKey([roster.id], false),
  })
}

export function releaseRoster({ eventId, uid, rosterId }) {
  return update(ref(database), {
    [`sessions/${eventId}/assignments/${rosterId}`]: null,
    [`users/${uid}/joinedEvents/${eventId}/seen`]: assignedKey([], false),
  })
}

// 主催者・指令が決めた担当を確定する。changes = [{ roster, uid, name }]（uid が空なら空ける）
export function saveAssignments(eventId, changes) {
  return update(ref(database), Object.fromEntries(changes.map(({ roster, uid, name }) => [
    `sessions/${eventId}/assignments/${roster.id}`,
    uid ? assignmentOf(uid, name, roster.name) : null,
  ])))
}

export function setDispatcher(eventId, uid, on) {
  return set(ref(database, `sessions/${eventId}/dispatchers/${uid}`), on ? true : null)
}

// 担当のお知らせを見たかどうかの目印
export function assignedKey(rosterIds, dispatcher) {
  return rosterIds.length || dispatcher ? `${[...rosterIds].sort().join(",")}|${dispatcher ? 1 : 0}` : ""
}

export function markApplicationsSeen(uid, eventId) {
  return set(ref(database, `users/${uid}/events/${eventId}/seenAt`), serverTimestamp())
}

export function markJoinedSeen(uid, eventId, patch) {
  return update(ref(database, `users/${uid}/joinedEvents/${eventId}`), patch)
}
