// ダイヤグラム（列車運行図）の計算
// 画面に依存しない処理だけを置く（時刻の変換・列車の線の点・駅の間隔）

// ダイヤの1日の始まり（行路組み立てと同じく 4:00。0:00〜3:59 は 24:00〜27:59 扱い）
export const DAY_START = 4 * 3600
export const DAY_LENGTH = 24 * 3600

// 駅間の最短所要時間がわからないときの仮の値（秒）
const FALLBACK_GAP = 120
// 極端に短い駅間で駅が重ならないようにする下限（秒）
const MIN_GAP = 30

// "630" "0630" "123045" "6:30" "06:30:15" → 秒。読めなければ -1
export function timeToSec(value) {
  if (value === undefined || value === null) return -1
  const text = String(value).trim()
  if (!text) return -1
  const colon = text.match(/^(\d{1,2})[:：](\d{2})(?:[:：](\d{2}))?/)
  if (colon) return Number(colon[1]) * 3600 + Number(colon[2]) * 60 + Number(colon[3] || 0)
  const digits = text.replace(/[^0-9]/g, "")
  if (digits.length < 3) return -1
  let hour, minute, second = 0
  if (digits.length <= 4) {
    hour = Number(digits.slice(0, -2) || "0")
    minute = Number(digits.slice(-2))
  } else {
    hour = Number(digits.slice(0, -4) || "0")
    minute = Number(digits.slice(-4, -2))
    second = Number(digits.slice(-2))
  }
  if ([hour, minute, second].some(Number.isNaN)) return -1
  return hour * 3600 + minute * 60 + second
}

// 秒 → "5:48" / 秒があれば "5:48:30"。24時以降は 0時台に戻して表示
export function formatSec(sec, withSeconds = true) {
  if (!Number.isFinite(sec) || sec < 0) return ""
  const s = Math.round(sec) % DAY_LENGTH
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const base = `${h}:${String(m).padStart(2, "0")}`
  return withSeconds && r ? `${base}:${String(r).padStart(2, "0")}` : base
}

// 列車の行（train.stations[i]）が路線の何番目の駅か
export function stationIndexOf(row, direction, stationCount) {
  const raw = Number(row?.rawIndex)
  if (!Number.isInteger(raw) || raw < 0 || raw >= stationCount) return -1
  return direction === "Nobori" ? stationCount - 1 - raw : raw
}

// 1本の列車の線の点を作る
// 返り値: [{ station, sec, kind: "arr" | "dep", row }]（時刻順。日付またぎは +24時間）
export function trainPoints(train, stationCount) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  const points = []
  let offset = null
  let prev = -Infinity

  const push = (station, raw, kind, row) => {
    const sec = timeToSec(raw)
    if (sec < 0) return
    if (offset === null) offset = sec < DAY_START ? DAY_LENGTH : 0
    let value = sec + offset
    // 前の点より6時間以上前に戻ったら、日付をまたいだとみなす
    if (value < prev - 6 * 3600) {
      offset += DAY_LENGTH
      value += DAY_LENGTH
    }
    prev = Math.max(prev, value)
    points.push({ station, sec: value, kind, row })
  }

  rows.forEach(row => {
    const station = stationIndexOf(row, train?.direction, stationCount)
    if (station < 0) return
    // 着・発のどちらもない行（時刻のない通過）は点を置かず、前後を直線で結ぶ
    if (row.arrival) push(station, row.arrival, "arr", row)
    if (row.departure) push(station, row.departure, "dep", row)
  })

  return points
}

// 駅間ごとの最短所要時間（秒）。gaps[i] は駅 i と駅 i+1 の間
// 全列車の「前の駅の発車 → 次の駅の到着」の最小値。OuDia と同じ考え方
export function stationGaps(pointLists, stationCount) {
  const count = Math.max(0, stationCount - 1)
  const best = new Array(count).fill(Infinity)
  const spans = []

  pointLists.forEach(points => {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]
      const b = points[i]
      if (a.station === b.station) continue
      const run = b.sec - a.sec
      if (!(run > 0)) continue
      const from = Math.min(a.station, b.station)
      const to = Math.max(a.station, b.station)
      if (to - from === 1) best[from] = Math.min(best[from], run)
      else spans.push({ from, to, run })
    }
  })

  // 隣どうしの時刻がない駅間は、時刻のない通過をはさんだ区間から割り振る
  const gaps = best.slice()
  spans.forEach(({ from, to, run }) => {
    let known = 0
    const unknown = []
    for (let i = from; i < to; i++) {
      if (Number.isFinite(best[i])) known += best[i]
      else unknown.push(i)
    }
    if (!unknown.length) return
    const share = Math.max(MIN_GAP, (run - known) / unknown.length)
    unknown.forEach(i => { gaps[i] = Math.min(gaps[i], share) })
  })

  return gaps.map(gap => (Number.isFinite(gap) ? Math.max(MIN_GAP, gap) : FALLBACK_GAP))
}

// 駅の縦位置（秒の累積）。0 が先頭の駅
export function stationOffsets(gaps) {
  const offsets = [0]
  gaps.forEach(gap => offsets.push(offsets[offsets.length - 1] + gap))
  return offsets
}

// 表示用の線の色。白に近い色は見えないので濃い灰色にする
export function lineColor(train) {
  const color = String(train?.diagramColor || train?.trainTypeColor || "").trim()
  const match = color.match(/^#([0-9a-f]{6})$/i)
  if (!match) return "#3b4650"
  const n = parseInt(match[1], 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  const light = (r * 299 + g * 587 + b * 114) / 1000
  return light > 225 ? "#3b4650" : color
}

// OuDia の線種 → SVG の stroke-dasharray
export function lineDash(style) {
  switch (String(style || "")) {
    case "SenStyle_Hasen": return "7 4"
    case "SenStyle_Tensen": return "2 3"
    case "SenStyle_Ittensasen": return "9 3 2 3"
    default: return undefined
  }
}

// 列車の始発・終着の駅名と時刻
export function trainEnds(train, points, stations) {
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) return null
  return {
    from: stations[first.station]?.name || "",
    fromSec: first.sec,
    to: stations[last.station]?.name || "",
    toSec: last.sec,
  }
}
