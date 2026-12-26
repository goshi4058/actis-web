// 支線（OuDiaSecond の分岐駅）の扱い
//
// OuDiaSecond では、支線の駅も1本の駅の並びに入れ、分岐駅は「分岐用の行」としてもう1行持つ
// （例: 0〜5 空港支線（5 は磯名の分岐用の行）、6〜31 本線、32〜36 宮之橋支線（32 は織本の分岐用の行））。
// 支線と本線を行き来する列車は、分岐用の行と本線の行の両方に時刻が入っていることもあれば、
// 分岐用の行が空欄で、本線の行から支線の次の駅へ直接飛んでいることもある（hopBetween で補う）。
//
// ここでは列車の走り方から「どの行どうしが線路でつながっているか」を調べ、
// つながっていない所で駅の並びを区切って「区間」（本線・各支線）にする。
// 分岐用の行（BrunchCoreEkiIndex）を読んでいない古いデータでも動くように、列車だけで判定する。

// 列車の行が、路線の駅の並びの何番目か
export function rowStationIndex(train, row, stationCount) {
  if (Number.isInteger(row?.stationIndex)) return row.stationIndex
  const raw = Number(row?.rawIndex)
  if (!Number.isInteger(raw)) return -1
  return train?.direction === "Nobori" ? stationCount - 1 - raw : raw
}

function sameName(a, b) {
  return String(a || "").replace(/\s/g, "") === String(b || "").replace(/\s/g, "")
}

// 駅名 → その名前の行の番号（分岐駅は2行以上）。駅の並びごとに1回だけ作る
const rowsByNameCache = new WeakMap()
function rowsByName(stations) {
  let map = rowsByNameCache.get(stations)
  if (!map) {
    map = new Map()
    stations.forEach((station, index) => {
      const name = String(station?.name || "").replace(/\s/g, "")
      map.set(name, [...(map.get(name) || []), index])
    })
    rowsByNameCache.set(stations, map)
  }
  return map
}

/**
 * 隣り合う停車・通過の行 a → b が、駅の並びのどの行からどの行へ走ったものか。
 * 分岐駅は同じ名前の行が2つ以上あるので、いちばん近い組にする
 * （本線の黒崎市 → 支線の久畑公園前 は、支線側の分岐用の行の黒崎市から数える。間に並ぶ本線の駅は通らない）。
 */
export function hopBetween(stations, a, b) {
  const rows = rowsByName(stations)
  const sameAs = index => rows.get(String(stations[index]?.name || "").replace(/\s/g, "")) || [index]
  let best = { from: a, to: b }
  for (const from of sameAs(a)) {
    for (const to of sameAs(b)) {
      if (Math.abs(from - to) < Math.abs(best.from - best.to)) best = { from, to }
    }
  }
  return best
}

// 列車がどの路線（ファイル）のものか。駅名が並びと合う路線を選ぶ
export function lineOfTrain(train, lines) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  if (!rows.length) return null
  if (lines.length === 1) return lines[0]
  return lines.find(line => {
    const stations = Array.isArray(line.stations) ? line.stations : []
    return rows.every(row => {
      const index = rowStationIndex(train, row, stations.length)
      return index >= 0 && index < stations.length && sameName(stations[index]?.name, row.name)
    })
  }) || null
}

/**
 * 路線の駅の並びを区間に分ける。
 * 戻り値: { segmentOf: [駅の番号 → 区間番号], ranges: [{ lo, hi }] }
 */
export function buildSegments(line, trains) {
  const stations = Array.isArray(line?.stations) ? line.stations : []
  const count = stations.length
  const linked = new Array(Math.max(0, count - 1)).fill(false)
  let any = false
  for (const train of trains) {
    const rows = Array.isArray(train?.stations) ? train.stations : []
    for (let i = 1; i < rows.length; i++) {
      // 同じ名前の行が続くのは分岐駅の乗り移り（線路のつながりではない）
      if (sameName(rows[i - 1].name, rows[i].name)) continue
      const a = rowStationIndex(train, rows[i - 1], count)
      const b = rowStationIndex(train, rows[i], count)
      if (a < 0 || b < 0) continue
      const { from, to } = hopBetween(stations, a, b)
      for (let k = Math.min(from, to); k < Math.max(from, to); k++) linked[k] = true
      any = true
    }
  }
  // 列車がなければ区切らない（ふつうの1本の路線として扱う）
  if (!any) linked.fill(true)
  const segmentOf = new Array(count).fill(0)
  const ranges = []
  let lo = 0
  for (let i = 0; i < count; i++) {
    segmentOf[i] = ranges.length
    if (i === count - 1 || !linked[i]) {
      ranges.push({ lo, hi: i })
      lo = i + 1
    }
  }
  return { segmentOf, ranges }
}

/** 駅名に合う行のうち、発車する行（分岐駅では2行あるので、発車時刻のある方） */
export function departureRowIndex(train, isMatch) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  let found = -1
  rows.forEach((row, index) => {
    if (!isMatch(row)) return
    if (row.departure || row.single || found === -1) found = index
  })
  return found
}

/**
 * その駅から列車が進む方面（「久野山方面」など）。
 * 発車した次の行が属する区間の、進む向きの端の駅名にする。
 */
export function headingOf(train, rowIndex, line, segments) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  const stations = Array.isArray(line?.stations) ? line.stations : []
  const here = rows[rowIndex]
  if (!here || !segments) return null
  const next = rows.slice(rowIndex + 1).find(row => !sameName(row.name, here.name))
  if (!next) return null
  const { from, to } = hopBetween(stations, rowStationIndex(train, here, stations.length), rowStationIndex(train, next, stations.length))
  const segment = segments.segmentOf[to]
  const range = segments.ranges[segment]
  if (!range) return null
  // 分岐駅で別の区間（支線）に乗り移った列車は、来た行の番号が区間の外にある → 区間の中での向きで判断
  const inside = from >= range.lo && from <= range.hi
  const forward = inside ? to > from : to - range.lo < range.hi - to ? true : false
  const end = forward ? range.hi : range.lo
  const name = stations[end]?.name || next.name
  return { key: `${segment}:${forward ? "+" : "-"}`, label: `${name}方面`, end: name, segment, forward }
}
