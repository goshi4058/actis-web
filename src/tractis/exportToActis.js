// TrACTIS: 補った内容（秒・番線・運用）を、OUD2 の解析結果と同じ形に当てはめて ACTIS へ渡す
//
// ACTIS の各ページ（発車標・スタフ・運用一覧など）は OUD2 の解析結果の形で動いているので、
// .oud の解析結果を写して、時刻に秒を足し、各駅の番線と運番・運用のつながりを書き込む。
// 補った内容そのもの（設定ファイルと同じ形の JSON）も supplement としてデータセットに残す
// → あとで .oud を上書きで上げ直しても当て直せるように。

import { TRACK_KIND } from "./trackProposal.js"
import { buildSettings } from "./settingsFile.js"
import { findTrain } from "./trainModel.js"
import { pickDiagram } from "../parser/oud2Parser.js"
import { rawToSec } from "../checker/oud2Checker.js"

const DAY = 24 * 3600

// 秒 → OuDia の時刻の書き方（HMM、秒があれば HMMSS）
export function secToRaw(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return ""
  const value = ((Math.round(sec) % DAY) + DAY) % DAY
  const hour = Math.floor(value / 3600)
  const minute = String(Math.floor((value % 3600) / 60)).padStart(2, "0")
  const second = value % 60
  return second ? `${hour}${minute}${String(second).padStart(2, "0")}` : `${hour}${minute}`
}

function shiftRaw(raw, delta) {
  if (!delta) return raw
  const sec = rawToSec(raw)
  return sec === null ? raw : secToRaw(sec + delta)
}

function clone(value) {
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value))
}

/**
 * 補った内容を当てはめた解析結果を作る（元の parsed は変えない）
 * - parsed: readOudBuffer の parsed
 * - model: buildModel(parsed)（秒の調整前）
 * - stations: TrACTIS の駅の配線
 * - work: { seconds, assign, ops }
 */
export function buildSupplementedParsed({ parsed, model, stations, work }) {
  const result = clone(parsed)
  const stationCount = result.stations.length

  // 駅の番線（ACTIS では番線の名前の一覧）。留置線も名前で並べる
  result.stations.forEach((station, index) => {
    const tracks = stations[index]?.tracks || []
    station.tracks = tracks.map(track => String(track.name || ""))
  })

  const all = [...(result.trains?.Kudari || []), ...(result.trains?.Nobori || [])]

  for (const train of model.trains) {
    const source = all[train.srcIndex]
    if (!source) continue
    const adjust = work.seconds?.[train.dia]?.[train.key] || null
    const assign = work.assign?.[train.dia]?.[train.key] || null
    for (const row of source.stations || []) {
      const stationIndex = source.direction === "Nobori" ? stationCount - 1 - Number(row.rawIndex) : Number(row.rawIndex)
      const delta = adjust?.[stationIndex]
      if (delta) {
        row.arrival = shiftRaw(row.arrival, Number(delta[0]) || 0)
        row.departure = shiftRaw(row.departure, Number(delta[1]) || 0)
      }
      const names = result.stations[stationIndex]?.tracks || []
      row.tracks = [...names]
      const trackIndex = assign?.[stationIndex]
      const track = stations[stationIndex]?.tracks?.[trackIndex]
      if (track && !row.isPass) {
        row.trackIdx = String(trackIndex) // 駅の番線一覧（tracks）の添字
        row.track = String(track.name || "")
        row.isStabling = track.kind === TRACK_KIND.stabling
      } else if (!row.isPass) {
        row.trackIdx = ""
        row.track = ""
      }
    }
  }

  // 運用: 運番と、前後の列車のつながり（運用一覧・スタフで使う）
  all.forEach(source => {
    source.unyo = ""
    source.nextTrainNo = ""
    source.previousTrainNo = ""
    source.operationSequence = null
    source.operationLength = null
    source.operationTurnback = null
  })
  for (const [diaText, ops] of Object.entries(work.ops || {})) {
    const dia = Number(diaText)
    for (const op of ops || []) {
      const members = op.items
        .filter(item => item.t === "r")
        .map(item => findTrain(model, dia, item.key))
        .filter(Boolean)
        .map(train => ({ train, source: all[train.srcIndex] }))
        .filter(entry => entry.source)
      members.forEach(({ source }, index) => {
        source.unyo = String(op.no || "")
        source.operationSequence = index + 1
        source.operationLength = members.length
        const next = members[index + 1]?.source
        const previous = members[index - 1]?.source
        source.nextTrainNo = next?.trainNo || ""
        source.previousTrainNo = previous?.trainNo || ""
        if (next) {
          const last = (source.stations || []).at(-1)
          const first = (next.stations || [])[0]
          source.operationTurnback = {
            station: last?.name || "",
            inTime: last?.arrival || last?.departure || "",
            outTime: first?.departure || first?.arrival || "",
            trackKey: last?.track || "",
          }
        }
      })
    }
  }

  return result
}

/**
 * ACTIS に保存する単位（datasetUpload の unit）を作る。diaIndexes で選んだダイヤだけ
 */
export function buildUploadUnits({ file, model, stations, work, diaIndexes }) {
  const supplemented = buildSupplementedParsed({ parsed: file.parsed, model, stations, work })
  const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations, model, work, diagrams: file.summary.diagrams })
  const extra = { source: "tractis", supplement: JSON.stringify(settings) }
  const diagrams = file.summary.diagrams.filter(diagram => diaIndexes.includes(diagram.index))
  if (file.summary.diagrams.length <= 1) {
    return { supplemented, units: [{ fileIndex: 0, data: supplemented, diaName: diagrams[0]?.name || "", diaIndex: diagrams[0]?.index ?? 0, multi: false, extra }] }
  }
  return {
    supplemented,
    units: diagrams.map(diagram => ({ fileIndex: 0, data: pickDiagram(supplemented, diagram.index), diaName: diagram.name, diaIndex: diagram.index, multi: true, extra })),
  }
}
