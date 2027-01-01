// TID（列車の位置の図）の配置。OUD2 の駅と番線・上下の本線から、簡略な線路の図を作る。画面には依存しない。
// 左から右へ下り。どの駅も、下り本線を上り本線より上にそろえる（駅によって番線の並びが逆のことがあるため）。
// 番線以外の配線（ポイントのつながり）は OUD2 にないので、待避線などは本線から分かれる形で描く。
import { buildSegments, hopBetween, rowStationIndex } from "../utils/branchLines.js"
import { positionOf } from "./runState.js"

export const COL = 190 // 駅と駅の間隔
export const TRACK = 36 // 番線の間隔
export const HALF = 52 // 番線の長さの半分
const HEAD = 44, FOOT = 34, GAP = 60
const COLUMNS = 8 // 1段に並べる駅の数

const mainIndex = (value, count, fallback) => {
  const index = value === "" || value === undefined || value === null ? NaN : Number(value)
  return Number.isInteger(index) && index >= 0 && index < count ? index : Math.min(fallback, count - 1)
}

// 1駅の番線。lane は上から何本目か
export function stationTracks(station) {
  const names = (Array.isArray(station?.tracks) ? station.tracks : Object.values(station?.tracks || {})).map(String)
  const tracks = names.length ? names : ["1", "2"]
  const down = mainIndex(station?.downMain, tracks.length, 0)
  const up = mainIndex(station?.upMain, tracks.length, down === 1 ? 0 : 1)
  const flip = down > up
  const lane = index => (flip ? tracks.length - 1 - index : index)
  return { tracks: tracks.map((name, index) => ({ name, lane: lane(index) })), down: lane(down), up: lane(up) }
}

/**
 * 図の配置。single: { "路線の番号_駅の番号": true }（その駅と次の駅の間が単線）
 * 戻り値: { width, height, strips: [{ line, rows: [駅の番号], x, top }], cells: Map("路線_駅" → [{ x, y0, station, … }]) }
 */
export function tidLayout(lines, trains) {
  // 段に並べる区間。長い区間は折り返し、折り返す駅は両方の段に出す（駅間が段をまたがないように）
  const pieces = []
  lines.forEach((line, lineIndex) => {
    const own = trains.filter(train => lines.length === 1 || (train.stations || []).every(row => {
      const index = rowStationIndex(train, row, line.stations.length)
      return line.stations[index]?.name === row.name
    }))
    for (const { lo, hi } of buildSegments(line, own).ranges) {
      for (let from = lo; from === lo || from < hi; from += COLUMNS - 1) {
        pieces.push({ lineIndex, lo: from, hi: Math.min(hi, from + COLUMNS - 1), continued: from > lo, continues: from + COLUMNS - 1 < hi })
      }
    }
  })
  // 短い区間は同じ段に並べる
  const shelves = []
  for (const piece of pieces) {
    const size = piece.hi - piece.lo + 1
    const shelf = shelves.find(item => item.used + size <= COLUMNS)
    if (shelf) { piece.column = shelf.used; shelf.used += size; shelf.pieces.push(piece) }
    else { piece.column = 0; shelves.push({ used: size, pieces: [piece] }) }
  }
  const cells = new Map()
  let top = 0, width = 0
  for (const shelf of shelves) {
    const info = shelf.pieces.flatMap(piece => Array.from({ length: piece.hi - piece.lo + 1 }, (_, i) => stationTracks(lines[piece.lineIndex].stations[piece.lo + i])))
    const above = Math.max(...info.map(item => item.down))
    const below = Math.max(...info.map(item => item.tracks.length - 1 - item.down))
    const base = top + HEAD + above * TRACK // 下り本線の高さ
    for (const piece of shelf.pieces) {
      piece.base = base
      for (let row = piece.lo; row <= piece.hi; row++) {
        const station = lines[piece.lineIndex].stations[row], item = stationTracks(station)
        const x = (piece.column + row - piece.lo + 0.5) * COL
        const key = `${piece.lineIndex}_${row}`
        const cell = {
          key, row, piece, x, name: station.name,
          // 折り返した段の先頭の駅は、前の段にもある。停車中の列車は前の段に出す
          repeat: piece.continued && row === piece.lo,
          downY: base, upY: base + (item.up - item.down) * TRACK,
          tracks: item.tracks.map(track => ({ name: track.name, y: base + (track.lane - item.down) * TRACK, main: track.lane === item.down || track.lane === item.up })),
        }
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(cell)
        width = Math.max(width, x + COL / 2)
      }
    }
    top = base + below * TRACK + FOOT + GAP
  }
  return { width, height: Math.max(0, top - GAP), pieces, cells }
}

const cellIn = (layout, lineIndex, row, piece = null) => {
  const list = layout.cells.get(`${lineIndex}_${row}`) || []
  return (piece ? list.find(cell => cell.piece === piece) : list.find(cell => !cell.repeat)) || list[0] || null
}

/** 本線の駅間の高さ（単線の区間は上下の真ん中） */
export function betweenY(a, b, direction, single) {
  const side = cell => (direction === "Nobori" ? cell.upY : cell.downY)
  return single ? (a.downY + a.upY + b.downY + b.upY) / 4 : (side(a) + side(b)) / 2
}

/** 列車を図のどこに置くか { x, y, moving }。走っていなければ null（始発駅で発車前は、発車の10分前から） */
export function placeTrain({ train, line, sec, state, lines, layout, single = {} }) {
  if (state?.cancelled || !line.length) return null
  const position = positionOf(line, sec, state)
  if (position.phase === "done" || (position.phase === "before" && line[0].dep + (state?.sec || 0) - sec > 600)) return null
  const lineIndex = lines.length === 1 ? 0 : lines.findIndex(item => (train.stations || []).every(row => item.stations[rowStationIndex(train, row, item.stations.length)]?.name === row.name))
  if (lineIndex < 0) return null
  const { stations } = lines[lineIndex]
  // 駅から駅へ、どの行をたどるか（時刻のない通過駅も順に通る。分岐駅の2行目は数えない）
  const hopsBetween = (a, b) => {
    const rows = train.stations.slice(a.index, b.index + 1)
    const hops = []
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].name === rows[i - 1].name) continue
      hops.push(hopBetween(stations, rowStationIndex(train, rows[i - 1], stations.length), rowStationIndex(train, rows[i], stations.length)))
    }
    return hops
  }
  const from = line[position.at], to = position.to === null ? line[position.at + 1] : line[position.to]
  const hops = to ? hopsBetween(from, to) : []
  // 停車中は、分岐駅なら、これから走る線のほうの行に置く
  const standing = hops.length ? hops[0].from : position.at > 0 ? hopsBetween(line[position.at - 1], from).at(-1)?.to : rowStationIndex(train, train.stations[from.index], stations.length)
  if (position.to === null) {
    const cell = cellIn(layout, lineIndex, standing)
    if (!cell) return null
    const track = cell.tracks.find(item => item.name === String(from.track))
    return { x: cell.x, y: track ? track.y : train.direction === "Nobori" ? cell.upY : cell.downY, moving: false, position }
  }
  // 駅間。通過駅に時刻がないときは、何駅分かをまとめて同じ速さで進む
  let rest = hops.reduce((sum, hop) => sum + Math.abs(hop.to - hop.from), 0) * position.progress
  const hop = hops.find((item, i) => {
    const size = Math.abs(item.to - item.from)
    if (rest <= size || i === hops.length - 1) return true
    rest -= size
    return false
  })
  if (!hop) return null
  const exact = hop.from + Math.sign(hop.to - hop.from) * rest
  const low = Math.max(Math.min(hop.from, hop.to), Math.min(Math.floor(exact), Math.max(hop.from, hop.to) - 1))
  const piece = (layout.cells.get(`${lineIndex}_${low + 1}`) || []).map(cell => cell.piece).find(item => item.lo <= low && item.hi >= low + 1)
  const a = cellIn(layout, lineIndex, low, piece), b = cellIn(layout, lineIndex, low + 1, piece)
  if (!a || !b || !piece) return null
  const ratio = exact - low
  return {
    x: a.x + (b.x - a.x) * Math.min(0.94, Math.max(0.06, ratio)),
    y: betweenY(a, b, train.direction, single?.[a.key]),
    moving: true,
    position,
  }
}
