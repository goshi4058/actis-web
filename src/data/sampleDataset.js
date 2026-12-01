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

// 停車する駅（通過しない・時刻がある）から名前で探す。無ければ真ん中あたりの停車駅
function stopAt(train, preferred) {
  const stops = (train?.stations || []).filter(st => !st.isPass && (st.arrival || st.departure))
  if (stops.length === 0) return null
  const inner = stops.slice(1, -1)
  return inner.find(st => st.name === preferred) || inner[Math.floor(inner.length / 2)] || stops[0]
}

// 01運用の列車から、行路組み立ての見本を3本作る。
//   1行路 → 2行路 は 5本目の列車の途中（西川）で、
//   2行路 → 3行路 は 8本目の列車の途中（緑ヶ丘）で乗務員交代する。
function buildSampleRosters(trainData) {
  const chain = Object.values(trainData)
    .filter(train => train.unyo === "01運用")
    .sort((a, b) => (a.operationSequence || 0) - (b.operationSequence || 0))

  // list: 担当する列車。startAt / endAt: 最初・最後の列車で途中から乗る・途中で降りる駅
  const make = (name, list, { withBreak = false, startAt = null, endAt = null } = {}) => {
    if (list.length === 0) return null
    const firstTrain = list[0]
    const lastTrain = list[list.length - 1]
    const first = startAt || firstTrain.stations[0]
    const last = endAt || lastTrain.stations[lastTrain.stations.length - 1]
    const items = [
      { type: "report", station: first.name, time: shiftHHMM(toHHMM(first.departure || first.arrival), -20), addedAt: 1 },
    ]
    list.forEach((train, i) => {
      items.push({
        type: "train",
        trainId: train.trainId,
        trainNo: train.trainNo,
        startDutyStation: i === 0 && startAt ? startAt.name : "",
        endDutyStation: i === list.length - 1 && endAt ? endAt.name : "",
        addedAt: 10 + i,
      })
      if (withBreak && i === 1 && list[i + 1]) {
        const end = train.stations[train.stations.length - 1]
        const nextStart = list[i + 1].stations[0]
        items.push({ type: "break", station: end.name, time: shiftHHMM(toHHMM(end.arrival), 2), endTime: shiftHHMM(toHHMM(nextStart.departure), -3), addedAt: 20 })
      }
    })
    items.push({ type: "finish", station: last.name, time: shiftHHMM(toHHMM(last.arrival || last.departure), 15), addedAt: 99 })
    return { name, crewType: "運転士", group: "中央乗務区", items, createdAt: SAMPLE_UPLOADED_AT, updatedAt: SAMPLE_UPLOADED_AT }
  }

  const change1 = chain[4] ? stopAt(chain[4], "西川") : null
  const change2 = chain[7] ? stopAt(chain[7], "緑ヶ丘") : null

  return {
    sample_roster_1: make("1行路", chain.slice(0, 5), { withBreak: true, endAt: change1 }),
    sample_roster_2: make("2行路", chain.slice(4, 8), { startAt: change1, endAt: change2 }),
    sample_roster_3: make("3行路", chain.slice(7, 11), { startAt: change2 }),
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
