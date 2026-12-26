// 発車標の路線名と、終点での乗り換え
//
// 路線名は、始点と終点の駅を選んだ区間に付ける。区間は駅の並び（branchLines.js が分けた本線・各支線）を
// たどった道のりなので、本線の途中で分けても、支線へまたがってもよい。
// 保存先: datasets/{datasetId}/boardSettings/routes = [{ from, to, name }]
import { headingOf, rowStationIndex } from "./branchLines.js"

const normalize = value => String(value ?? "").replace(/\s/g, "")
const DAY = 86400

export function routesOf(settings) {
  const saved = settings?.routes
  return (Array.isArray(saved) ? saved : Object.values(saved || {}))
    .filter(item => item && item.from && item.to && String(item.name || "").trim())
    .map(item => ({ from: String(item.from), to: String(item.to), name: String(item.name) }))
}

/**
 * 2つの駅のあいだの道のり（いちばん短いもの）。同じ名前の駅（分岐駅の2行）は1つの駅とみなす。
 * 戻り値: 駅間の番号の配列（i は並びの i 番目と i+1 番目の駅のあいだ）。つながっていなければ null
 */
export function pathBetween(stations, segments, from, to) {
  const start = normalize(from)
  const goal = normalize(to)
  if (!start || !goal || start === goal) return null
  const next = new Map()
  const link = (a, b, edge) => next.set(a, [...(next.get(a) || []), { name: b, edge }])
  for (const range of segments.ranges) {
    for (let i = range.lo; i < range.hi; i++) {
      const a = normalize(stations[i]?.name)
      const b = normalize(stations[i + 1]?.name)
      link(a, b, i)
      link(b, a, i)
    }
  }
  const cameFrom = new Map([[start, null]])
  const queue = [start]
  for (let head = 0; head < queue.length && !cameFrom.has(goal); head++) {
    for (const step of next.get(queue[head]) || []) {
      if (cameFrom.has(step.name)) continue
      cameFrom.set(step.name, { name: queue[head], edge: step.edge })
      queue.push(step.name)
    }
  }
  if (!cameFrom.has(goal)) return null
  const path = []
  for (let step = cameFrom.get(goal); step; step = cameFrom.get(step.name)) path.unshift(step.edge)
  return path
}

/** 駅間の番号 → 路線名。区間が重なるところは、短い方（細かく決めた方）の名前にする */
export function routeMapOf(routes, line, segments) {
  const stations = Array.isArray(line?.stations) ? line.stations : []
  const map = new Map()
  routes
    .map(route => ({ name: route.name.trim(), path: pathBetween(stations, segments, route.from, route.to) }))
    .filter(route => route.name && route.path)
    .sort((a, b) => b.path.length - a.path.length)
    .forEach(route => route.path.forEach(edge => map.set(edge, route.name)))
  return map
}

// その駅（rowIndex の行）を出てから終着までに通る、駅間ごとの路線名（名前がなければ空）
function routesAhead(train, rowIndex, line, segments, routeMap) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  const stations = Array.isArray(line?.stations) ? line.stations : []
  const names = []
  for (let i = Math.max(0, rowIndex) + 1; i < rows.length; i++) {
    // 分岐駅の2行（同じ駅）の乗り移りは、走った区間に数えない
    if (normalize(rows[i].name) === normalize(rows[i - 1].name)) continue
    const to = rowStationIndex(train, rows[i], stations.length)
    const range = segments.ranges[segments.segmentOf[to]]
    if (!range) continue
    let from = rowStationIndex(train, rows[i - 1], stations.length)
    // 分岐駅の本線側の行からそのまま支線の駅へ続く列車は、支線側の行から数える
    if (from < range.lo || from > range.hi) {
      from = stations.findIndex((station, index) => index >= range.lo && index <= range.hi && normalize(station.name) === normalize(rows[i - 1].name))
      if (from < 0) continue
    }
    if (from < to) for (let edge = from; edge < to; edge++) names.push(routeMap.get(edge) || "")
    else for (let edge = from - 1; edge >= to; edge--) names.push(routeMap.get(edge) || "")
  }
  return names
}

/** その駅を出てすぐ走る路線の名前（route）と、そのあとに入る別の路線の名前（through＝直通先） */
export function routeInfo(train, rowIndex, line, segments, routeMap) {
  if (!line || !segments || !routeMap?.size) return { route: "", through: [] }
  const names = routesAhead(train, rowIndex, line, segments, routeMap)
  const route = names[0] || ""
  return { route, through: [...new Set(names)].filter(name => name && name !== route) }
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
 * 戻り値: [{ train, rowIndex, station, time }]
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
      best.set(key, { train: other, station: last.name, time: first.departure || first.single, rowIndex: from, wait })
    }
  }
  return [...best.values()].sort((a, b) => a.wait - b.wait)
}
