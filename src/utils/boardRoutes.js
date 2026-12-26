// 発車標の路線名と、終点での乗り換え
//
// 路線名は区間（branchLines.js の buildSegments が分ける本線・各支線）ごとに付ける。
// 保存先: datasets/{datasetId}/boardSettings/routes = [{ from, to, name }]（from・to は区間の両端の駅名）
import { headingOf, rowStationIndex } from "./branchLines.js"

const normalize = value => String(value ?? "").replace(/\s/g, "")
const DAY = 86400

export function routesOf(settings) {
  const saved = settings?.routes
  return (Array.isArray(saved) ? saved : Object.values(saved || {}))
    .filter(item => item && item.from && item.to && String(item.name || "").trim())
    .map(item => ({ from: String(item.from), to: String(item.to), name: String(item.name) }))
}

// 区間に両端の駅が入っていれば、その区間の路線名とみなす（延伸などで端の駅が変わっても引き継ぐ）
function matchesRange(route, stations, range) {
  const names = stations.slice(range.lo, range.hi + 1).map(station => normalize(station?.name))
  return names.includes(normalize(route.from)) && names.includes(normalize(route.to))
}

export function routeNameOf(routes, stations, range) {
  if (!range) return ""
  return routes.find(route => matchesRange(route, stations, range))?.name || ""
}

export function setRouteName(routes, stations, range, name) {
  const rest = routes.filter(route => !matchesRange(route, stations, range))
  return name ? [...rest, { from: stations[range.lo].name, to: stations[range.hi].name, name }] : rest
}

/** その駅（rowIndex の行）を出たあとに入る、別の路線の名前（直通先）。名前を付けた区間だけ */
export function throughRoutes(train, rowIndex, line, segments, routes) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  const stations = Array.isArray(line?.stations) ? line.stations : []
  if (!segments || !routes.length) return []
  const path = []
  for (let i = Math.max(0, rowIndex) + 1; i < rows.length; i++) {
    // 分岐駅の2行（同じ駅）の乗り移りは、走った区間に数えない
    if (normalize(rows[i].name) === normalize(rows[i - 1].name)) continue
    const segment = segments.segmentOf[rowStationIndex(train, rows[i], stations.length)]
    if (segment !== undefined && path[path.length - 1] !== segment) path.push(segment)
  }
  const names = path.map(segment => routeNameOf(routes, stations, segments.ranges[segment]).trim())
  return [...new Set(names.slice(1))].filter(name => name && name !== names[0])
}

function seconds(value) {
  const digits = String(value ?? "").replace(/\D/g, "")
  if (!digits) return -1
  const six = digits.length <= 4 ? digits + "00" : digits
  return Number(six.slice(0, -4) || 0) * 3600 + Number(six.slice(-4, -2)) * 60 + Number(six.slice(-2))
}

/**
 * 終点に着いたあと、その駅始発の列車に乗り換えられるもの。方面ごとに、いちばん早い1本。
 * 来た方へ折り返す列車（次の駅がもう通った駅）は除く。
 * candidates: 乗れる列車だけ。contextOf(train) → { line, segments }
 * 戻り値: [{ train, station, time, heading }]
 */
export function terminalTransfers(train, candidates, contextOf, maxMinutes) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  if (rows.length < 2) return []
  const last = rows[rows.length - 1]
  const terminal = normalize(last.name)
  const arrival = seconds(last.arrival || last.single)
  if (arrival < 0) return []
  const visited = new Set(rows.map(row => normalize(row.name)))

  const best = new Map()
  for (const other of candidates) {
    const first = other?.stations?.[0]
    if (!first || other === train || normalize(first.name) !== terminal) continue
    const next = other.stations.find(row => normalize(row.name) !== terminal)
    if (!next || visited.has(normalize(next.name))) continue
    const departure = seconds(first.departure || first.single)
    if (departure < 0) continue
    // 0時をまたぐ乗り換えも数える
    const wait = (((departure - arrival) % DAY) + DAY) % DAY
    if (wait < 60 || wait > maxMinutes * 60) continue
    // 分岐駅は2行あることがあるので、次の駅の直前の行から方面を見る
    const from = other.stations.indexOf(next) - 1
    const { line, segments } = contextOf(other) || {}
    const heading = line ? headingOf(other, from, line, segments) : null
    const key = heading?.key || normalize(next.name)
    if (!best.has(key) || best.get(key).wait > wait) {
      best.set(key, { train: other, station: last.name, time: first.departure || first.single, heading, wait })
    }
  }
  return [...best.values()].sort((a, b) => a.wait - b.wait)
}
