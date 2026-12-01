// サンプルダイヤ「ACTIS本線（サンプル）」
// 架空の路線の OUD2（sample-actis-honsen.oud2）を、通常のアップロードと同じ解析・保存処理で
// ユーザーのデータに追加する。各アカウントで最初に1回だけ自動で追加し（sampleSeededAt で記録）、
// 削除したあとは「ダイヤ管理」から追加し直せる。

import { get, ref, update } from "firebase/database"
import { database } from "../firebase/config"
import parseOud2 from "../parser/oud2Parser"
import { buildDatasetUpdates } from "../utils/datasetUpload"

export const SAMPLE_DATASET_ID = "sample_actis_honsen"
export const SAMPLE_DATASET_NAME = "ACTIS本線（サンプル）"
const SAMPLE_FILE_NAME = "ACTIS本線（サンプル）.oud2"
// 自分のダイヤより後ろに並ぶように、追加日時は古い固定値にする
const SAMPLE_UPLOADED_AT = Date.UTC(2026, 0, 1)

function toHHMM(raw) {
  const digits = String(raw || "").replace(/[^0-9]/g, "")
  if (digits.length < 3) return ""
  const hm = digits.length <= 4 ? digits : digits.slice(0, -2)
  const minutes = Number(hm.slice(0, -2)) * 60 + Number(hm.slice(-2))
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}

function shiftHHMM(hhmm, delta) {
  const [h, m] = hhmm.split(":").map(Number)
  const total = (((h * 60 + m + delta) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`
}

// 01運用の列車から、行路組み立ての見本を2本作る
function buildSampleRosters(trainData) {
  const chain = Object.values(trainData)
    .filter(train => train.unyo === "01運用")
    .sort((a, b) => (a.operationSequence || 0) - (b.operationSequence || 0))

  const make = (name, list, withBreak) => {
    if (list.length === 0) return null
    const first = list[0].stations[0]
    const last = list[list.length - 1].stations[list[list.length - 1].stations.length - 1]
    const items = [
      { type: "report", station: first.name, time: shiftHHMM(toHHMM(first.departure), -20), addedAt: 1 },
    ]
    list.forEach((train, i) => {
      items.push({ type: "train", trainId: train.trainId, trainNo: train.trainNo, startDutyStation: "", endDutyStation: "", addedAt: 10 + i })
      if (withBreak && i === 1 && list[i + 1]) {
        const end = train.stations[train.stations.length - 1]
        const nextStart = list[i + 1].stations[0]
        items.push({ type: "break", station: end.name, time: shiftHHMM(toHHMM(end.arrival), 2), endTime: shiftHHMM(toHHMM(nextStart.departure), -3), addedAt: 20 })
      }
    })
    items.push({ type: "finish", station: last.name, time: shiftHHMM(toHHMM(last.arrival), 15), addedAt: 99 })
    return { name, crewType: "運転士", group: "中央乗務区", items, createdAt: SAMPLE_UPLOADED_AT, updatedAt: SAMPLE_UPLOADED_AT }
  }

  return {
    sample_roster_1: make("1行路", chain.slice(0, 4), true),
    sample_roster_2: make("2行路", chain.slice(4, 8), false),
  }
}

// サンプルダイヤの書き込み内容（multi-path update 用）を作る
export async function buildSampleUpdates(uid) {
  const { default: text } = await import("./sample-actis-honsen.oud2?raw")
  const parsed = parseOud2(text, SAMPLE_FILE_NAME)

  const { updates, trainData } = buildDatasetUpdates(uid, [parsed], {
    datasetId: SAMPLE_DATASET_ID,
    name: SAMPLE_DATASET_NAME,
    uploadedAt: SAMPLE_UPLOADED_AT,
    now: SAMPLE_UPLOADED_AT,
    extra: { isSample: true },
  })

  const rosters = buildSampleRosters(trainData)
  Object.entries(rosters).forEach(([id, roster]) => {
    if (roster) updates[`users/${uid}/datasets/${SAMPLE_DATASET_ID}/crewRosters/${id}`] = roster
  })
  return updates
}

// サンプルダイヤを追加する（すでにあれば上書き）
export async function addSampleDataset(uid) {
  const updates = await buildSampleUpdates(uid)
  updates[`users/${uid}/sampleSeededAt`] = Date.now()
  await update(ref(database), updates)
  return SAMPLE_DATASET_ID
}

// まだ一度も追加していないアカウントにだけ、自動で追加する
export async function ensureSampleDataset(uid) {
  const flag = await get(ref(database, `users/${uid}/sampleSeededAt`))
  if (flag.exists()) return false
  await addSampleDataset(uid)
  return true
}
