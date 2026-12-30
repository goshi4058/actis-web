// 列車の保存形式（サーバーに置く短い形 ⇔ 画面で使う形）
//
// 解析結果のままだと、全列車が駅ごとに駅名・番線の一覧などを持ち、1本 5〜11KB になる。
// 駅名などは路線（lines/{line}.stations）に1つあれば足りるので、保存する直前に短い形へ変え、
// 読み込んだ直後に元の形へ戻す。各ページは今までどおりの形だけを見る。
//
// 短い形（v: 2）:
//   line  : 路線のキー（この路線の stations で復元する）
//   rows  : 走る駅の行。"駅の番号,stopType,着,発,trackIdx" を ; でつなぐ。
//           着・発が片方だけの書き方（single）だった行は、最後に ",s" を付ける
//   more  : 上から復元できない項目だけ { 行の番号: { 項目: 値 } }
//   guide : 停車駅の案内用。全行の stopType を1文字ずつ並べたもの
// 復元できない形の列車は、短くせずそのまま保存する（v なし）。
import { getTrackDisplay } from "../utils/trackDisplay.js"

const VERSION = 2

// 保存しても読む所がない項目（TrACTIS は手元で解析したものを使う）
export function dropUnused(train) {
  const rest = { ...train }
  delete rest.rawTimes
  delete rest.timeRaw
  return rest
}

// Firebase は null・空の配列・空のオブジェクトを保存しないので、比べる前にそろえる
function saved(value) {
  if (value === null || value === undefined) return undefined
  if (typeof value !== "object") return value
  const isArray = Array.isArray(value)
  const entries = Object.entries(value).map(([key, item]) => [key, saved(item)]).filter(([, item]) => item !== undefined)
  if (!entries.length) return undefined
  if (!isArray) return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
  const list = []
  for (const [key, item] of entries) list[Number(key)] = item
  return list
}
const same = (a, b) => JSON.stringify(saved(a) ?? null) === JSON.stringify(saved(b) ?? null)

function expandRow(text, stations, direction) {
  const [index, stopType, arrival, departure, trackIdx, single] = text.split(",")
  const stationIndex = Number(index)
  const station = stations[stationIndex] || {}
  return {
    rawIndex: direction === "Nobori" ? stations.length - 1 - stationIndex : stationIndex,
    stationIndex,
    name: station.name || "",
    shortName: station.timeName || "",
    diagramName: station.diagramName || "",
    trackIdx,
    track: getTrackDisplay(station, trackIdx),
    tracks: Array.isArray(station.tracks) ? station.tracks : [],
    arrival,
    departure,
    single: single ? departure || arrival : "",
    isPass: stopType === "2",
    stopType,
    remarks: "",
    operationRemarks: [],
  }
}

function expandGuide(guide, stations, direction, rows) {
  const byRow = new Map(rows.map(row => [row.rawIndex, row]))
  return [...guide].map((stopType, index) => {
    const station = stations[direction === "Nobori" ? stations.length - 1 - index : index] || {}
    const row = byRow.get(index)
    return {
      name: station.name || "",
      timeName: station.timeName || "",
      stopType,
      isPass: stopType === "2",
      arrival: row?.arrival || "",
      departure: row?.departure || "",
      single: row?.single || "",
    }
  })
}

export function isPacked(train) {
  return train?.v === VERSION && typeof train.rows === "string"
}

/** 画面で使う形 → 短い形。line は路線のキー、stations はその路線の駅 */
export function packTrain(train, line, stations) {
  const rest = dropUnused(train)
  const rows = Array.isArray(train.stations) ? train.stations : []
  const guide = Array.isArray(train.stopGuide) ? train.stopGuide : []
  const direction = train.direction
  const list = Array.isArray(stations) ? stations : []
  if (!rows.length || !list.length || (direction !== "Kudari" && direction !== "Nobori")) return rest

  const more = {}
  const texts = []
  for (const [position, row] of rows.entries()) {
    const stationIndex = row.stationIndex ?? (direction === "Nobori" ? list.length - 1 - Number(row.rawIndex) : Number(row.rawIndex))
    if (!list[stationIndex]) return rest
    const cells = [row.stopType, row.arrival, row.departure, row.trackIdx].map(value => String(value ?? ""))
    if (cells.some(cell => /[,;]/.test(cell))) return rest
    const text = [stationIndex, ...cells, ...(row.single && row.single === (row.departure || row.arrival) ? ["s"] : [])].join(",")
    const restored = expandRow(text, list, direction)
    const extra = {}
    for (const key of new Set([...Object.keys(row), ...Object.keys(restored)])) {
      if (same(row[key], restored[key])) continue
      // 元が空なのに復元すると値が付く項目は "" で消す（配列は短い形をあきらめる）
      if (saved(row[key]) !== undefined) extra[key] = row[key]
      else if (Array.isArray(restored[key])) return rest
      else extra[key] = ""
    }
    if (Object.keys(extra).length) more[`r${position}`] = extra
    texts.push(text)
  }

  const packed = { ...rest, v: VERSION, line, rows: texts.join(";") }
  delete packed.stations
  if (Object.keys(more).length) packed.more = more

  const types = guide.map(item => String(item?.stopType ?? ""))
  const guideFits = guide.length <= list.length && types.every(type => type.length === 1) &&
    expandGuide(types.join(""), list, direction, []).every((item, index) => item.name === guide[index].name && item.timeName === (guide[index].timeName || ""))
  if (guideFits) {
    delete packed.stopGuide
    if (guide.length) packed.guide = types.join("")
  }
  return packed
}

/** 短い形 → 画面で使う形。短い形でなければそのまま返す */
export function unpackTrain(train, lines) {
  if (!isPacked(train)) return train
  const stations = lines?.[train.line]?.stations
  if (!Array.isArray(stations) || !stations.length) {
    console.error("ACTIS: 列車の路線が見つからないため、駅の時刻を表示できません", train.trainId)
    return { ...train, stations: [], stopGuide: [] }
  }
  const { v, line, rows, more, guide, ...rest } = train  
  const list = rows.split(";").map((text, position) => ({ ...expandRow(text, stations, rest.direction), ...(more?.[`r${position}`] || {}) }))
  return {
    ...rest,
    stations: list,
    stopGuide: guide ? expandGuide(guide, stations, rest.direction, list) : rest.stopGuide || [],
  }
}

export function unpackTrains(trains, lines) {
  if (!trains || typeof trains !== "object") return trains
  return Object.fromEntries(Object.entries(trains).map(([id, train]) => [id, unpackTrain(train, lines)]))
}
