// TrACTIS: ダイヤから駅の配線（ホーム・留置線の数）を推測する
//
// 旧 OuDia には番線の情報がないので、列車の止まり方から次を数える。
// - 同じ方向で同時に止まっている（または通過する）列車の最大本数 → その方向のホームの数
// - 停車中に後続が通過・先発する → 待避（副本線が必要）
// - 終着した列車と次に始発する列車を組にして、折返しで止まっている時間を出す
//   短い（STABLE_MIN 未満）→ ホームで折返し、長い → 留置線の候補
// 推測できないこと（島式で上下兼用か、番線の名前など）は人が直す前提。

export const TRACK_KIND = { platform: 0, stabling: 1 }
export const TRACK_DIR = { down: 0, up: 1, both: 2 }

export const STABLE_MIN = 30 * 60 // これ以上止まっていたら留置線の候補
const MIN_TURN = 60 // 折返しに最低限かかる時間
const PASS_HALF = 15 // 通過列車が線をふさぐ時間（前後）
const MIN_DWELL = 30 // 着発が同じ時刻のときの停車時間
export const DAY = 24 * 3600
export const DAY_START = 3 * 3600 // これより前の時刻は翌日として扱う

export function toSec(value) {
  const digits = String(value ?? "").replace(/[^0-9]/g, "")
  if (!digits) return null
  let hour, minute, second = 0
  if (digits.length <= 4) {
    hour = Number(digits.slice(0, -2) || "0")
    minute = Number(digits.slice(-2))
  } else {
    hour = Number(digits.slice(0, -4) || "0")
    minute = Number(digits.slice(-4, -2))
    second = Number(digits.slice(-2))
  }
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null
  return hour * 3600 + minute * 60 + second
}

export function formatSec(sec, withSeconds = false) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return ""
  const value = Math.round(sec)
  const hour = Math.floor(value / 3600)
  const minute = Math.floor((value % 3600) / 60)
  const second = value % 60
  const base = `${hour}:${String(minute).padStart(2, "0")}`
  return withSeconds || second ? `${base}:${String(second).padStart(2, "0")}` : base
}

// 列車ごとに、駅の並び順（下り方向の駅番号）で着発・通過の時刻を並べる
export function buildTrainPath(train, stationCount) {
  const raws = Array.isArray(train.rawTimes) ? train.rawTimes : []
  const isUp = train.direction === "Nobori"
  const points = []
  raws.forEach((raw, i) => {
    if (!raw || (raw.stopType !== "1" && raw.stopType !== "2")) return
    const station = isUp ? stationCount - 1 - i : i
    if (station < 0 || station >= stationCount) return
    const isPass = raw.stopType === "2"
    let arr = toSec(raw.arrival)
    let dep = toSec(raw.departure)
    const single = toSec(raw.single)
    if (arr === null && dep === null && single !== null) {
      arr = single
      dep = single
    }
    points.push({ station, isPass, arr, dep })
  })
  if (!points.length) return []

  // 最初と最後は始発・終着（通過扱いにはしない）
  const first = points[0]
  const last = points[points.length - 1]
  if (first.dep === null) first.dep = first.arr
  if (last.arr === null) last.arr = last.dep
  first.isStart = true
  last.isEnd = true
  first.arr = null
  last.dep = null

  // 日付をまたぐ時刻を、列車の中で単調に増えるように直す
  let previous = null
  let offset = 0
  const firstTime = first.dep
  if (firstTime !== null && firstTime < DAY_START) offset = DAY
  for (const point of points) {
    for (const key of ["arr", "dep"]) {
      if (point[key] === null) continue
      let value = point[key] + offset
      if (previous !== null && value < previous - 3600) {
        offset += DAY
        value += DAY
      }
      point[key] = value
      previous = value
    }
  }

  // 時刻のない通過は前後の時刻から割り振る
  for (let i = 0; i < points.length; i++) {
    const point = points[i]
    if (!point.isPass || point.arr !== null || point.dep !== null) continue
    let before = null
    let beforeIndex = i
    for (let j = i - 1; j >= 0; j--) {
      const time = points[j].dep ?? points[j].arr
      if (time !== null) { before = time; beforeIndex = j; break }
    }
    let after = null
    let afterIndex = i
    for (let j = i + 1; j < points.length; j++) {
      const time = points[j].arr ?? points[j].dep
      if (time !== null) { after = time; afterIndex = j; break }
    }
    if (before !== null && after !== null) {
      const ratio = (i - beforeIndex) / Math.max(1, afterIndex - beforeIndex)
      point.arr = point.dep = before + (after - before) * ratio
      point.estimated = true
    }
  }
  return points
}

function maxOverlap(intervals) {
  const events = []
  for (const [start, end] of intervals) {
    if (start === null || end === null || end < start) continue
    events.push([start, 1], [end, -1])
  }
  // 同じ時刻なら、出る方を先に数える（入れ替わりは重なりにしない）
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let current = 0
  let best = 0
  for (const [, delta] of events) {
    current += delta
    if (current > best) best = current
  }
  return best
}

// 終着した列車と、その後に同じ駅から始発する列車を組にする（ダイヤごと）
function pairTurnbacks(ends, starts) {
  const pairs = []
  const usedStarts = new Set()
  const sortedEnds = [...ends].sort((a, b) => a.time - b.time)
  const sortedStarts = [...starts].sort((a, b) => a.time - b.time)
  const unmatchedEnds = []
  for (const end of sortedEnds) {
    const start = sortedStarts.find(item => !usedStarts.has(item) && item.time >= end.time + MIN_TURN)
    if (start) {
      usedStarts.add(start)
      pairs.push({ end, start, arr: end.time, dep: start.time })
    } else {
      unmatchedEnds.push(end)
    }
  }
  // その日のうちに出ない編成は、翌朝の始発（残った始発の早い順）と組にする
  const unmatchedStarts = sortedStarts.filter(item => !usedStarts.has(item))
  unmatchedEnds.forEach((end, index) => {
    const start = unmatchedStarts[index]
    if (start) {
      pairs.push({ end, start, arr: end.time, dep: start.time + DAY, overnight: true })
    } else {
      pairs.push({ end, start: null, arr: end.time, dep: end.time + 6 * 3600, overnight: true, open: true })
    }
  })
  unmatchedStarts.slice(unmatchedEnds.length).forEach(start => {
    pairs.push({ end: null, start, arr: start.time - 6 * 3600, dep: start.time, overnight: true, open: true })
  })
  return pairs
}

function stationScaleLabel(scale) {
  return /Syuyou/i.test(String(scale || "")) ? "主要駅" : "一般駅"
}

function stationFormatLabel(format) {
  const value = String(format || "")
  if (/Hatsuchaku/i.test(value)) return "発着"
  if (/KudariChaku/i.test(value)) return "下り着"
  if (/NoboriChaku/i.test(value)) return "上り着"
  return "発"
}

// 推測した結果を、編集できる配線（番線の並び）にする
function buildTracks({ down, up, shared, stabling }) {
  const tracks = []
  let number = 1
  for (let i = 0; i < down; i++) {
    tracks.push({ name: String(number++), dir: TRACK_DIR.down, kind: TRACK_KIND.platform, note: down > 1 ? (i === 0 ? "主本線" : "副本線") : "" })
  }
  for (let i = 0; i < up; i++) {
    const isMain = i === up - 1
    tracks.push({ name: String(number++), dir: TRACK_DIR.up, kind: TRACK_KIND.platform, note: up > 1 ? (isMain ? "主本線" : "副本線") : "" })
  }
  for (let i = 0; i < shared; i++) {
    tracks.push({ name: String(number++), dir: TRACK_DIR.both, kind: TRACK_KIND.platform, note: "折返し" })
  }
  for (let i = 0; i < stabling; i++) {
    tracks.push({ name: `留置${i + 1}`, dir: TRACK_DIR.both, kind: TRACK_KIND.stabling, capacity: 1, note: "" })
  }
  return tracks
}

/**
 * 駅の配線を提案する。
 * @param parsed parseOud2 の結果（.oud でも同じ形）
 * @returns 駅ごとの { index, name, scaleLabel, formatLabel, tracks, reasons, review, evidence }
 */
export function proposeStations(parsed) {
  const stations = parsed?.stations || []
  const count = stations.length
  const trains = [...(parsed?.trains?.Kudari || []), ...(parsed?.trains?.Nobori || [])]

  const perStation = stations.map(() => ({
    down: [], up: [], passDown: [], passUp: [], ends: new Map(), starts: new Map(), overtakes: 0, servedDown: false, servedUp: false,
  }))

  const trainPaths = []
  for (const train of trains) {
    const path = buildTrainPath(train, count)
    if (!path.length) continue
    const dirKey = train.direction === "Nobori" ? "up" : "down"
    const label = `${train.trainNo || "（番号なし）"}${train.type ? ` ${train.type}` : ""}`
    trainPaths.push({ train, path, dirKey, label })
    for (const point of path) {
      const bucket = perStation[point.station]
      if (dirKey === "down") bucket.servedDown = true
      else bucket.servedUp = true
      const dia = Number(train.diaIndex) || 0
      if (point.isStart || point.isEnd) {
        const map = point.isStart ? bucket.starts : bucket.ends
        if (!map.has(dia)) map.set(dia, [])
        map.get(dia).push({ time: point.isStart ? point.dep : point.arr, label, dirKey })
        continue
      }
      if (point.isPass) {
        if (point.arr === null) continue
        const list = dirKey === "down" ? bucket.passDown : bucket.passUp
        list.push({ start: point.arr - PASS_HALF, end: point.arr + PASS_HALF, label, dia })
        continue
      }
      const arr = point.arr ?? point.dep
      const dep = point.dep ?? point.arr
      if (arr === null || dep === null) continue
      const list = dirKey === "down" ? bucket.down : bucket.up
      list.push({ start: arr, end: Math.max(dep, arr + MIN_DWELL), label, dia })
    }
  }

  return stations.map((station, index) => {
    const bucket = perStation[index]
    const isTerminal = index === 0 || index === count - 1
    const reasons = []
    const evidence = { down: bucket.down, up: bucket.up, passDown: bucket.passDown, passUp: bucket.passUp, turn: [], stable: [] }

    // 待避: 停車中（1 分以上）に同じ方向の列車が通過する、または後から来て先に出る。
    // 時刻は分単位なので、通過が着と同じ分（30 秒前まで）でも待避とみなす。
    const passTime = pass => (pass.start + pass.end) / 2
    const isOvertaking = (stop, pass) => pass.dia === stop.dia && passTime(pass) >= stop.start - 30 && passTime(pass) <= stop.end
    const countOvertakes = (stops, passes) => {
      let total = 0
      for (const stop of stops) {
        if (stop.end - stop.start < 60) continue
        const overtaken = passes.some(pass => isOvertaking(stop, pass))
          || stops.some(other => other !== stop && other.dia === stop.dia && other.start > stop.start && other.end < stop.end)
        if (overtaken) total++
      }
      return total
    }
    const overtakeDown = countOvertakes(bucket.down, bucket.passDown)
    const overtakeUp = countOvertakes(bucket.up, bucket.passUp)
    // 線をふさぐ区間として数える通過は、待避中の列車を追い越すものだけ
    // （分単位の時刻なので、ふつうの続行運転まで重なりに数えないように）
    const overtakingPasses = (stops, passes) => passes.flatMap(pass => {
      const stop = stops.find(item => item.end - item.start >= 60 && isOvertaking(item, pass))
      if (!stop) return []
      const time = Math.min(Math.max(passTime(pass), stop.start + 1), stop.end - 1)
      return [{ ...pass, start: time - 1, end: time + 1 }]
    })
    const relevantPassDown = overtakingPasses(bucket.down, bucket.passDown)
    const relevantPassUp = overtakingPasses(bucket.up, bucket.passUp)

    // 同時に線をふさぐ本数（ダイヤごとに数えて、いちばん多いダイヤを採る）
    const dias = new Set([...bucket.down, ...bucket.up, ...bucket.passDown, ...bucket.passUp].map(item => item.dia))
    bucket.ends.forEach((_, dia) => dias.add(dia))
    bucket.starts.forEach((_, dia) => dias.add(dia))
    let needDown = 0
    let needUp = 0
    let needAll = 0
    let needStable = 0
    let turnCount = 0
    let stableCount = 0
    for (const dia of dias) {
      const pick = list => list.filter(item => item.dia === dia).map(item => [item.start, item.end])
      const down = [...pick(bucket.down), ...pick(relevantPassDown)]
      const up = [...pick(bucket.up), ...pick(relevantPassUp)]
      const pairs = pairTurnbacks(bucket.ends.get(dia) || [], bucket.starts.get(dia) || [])
      const platformTurns = []
      const stables = []
      for (const pair of pairs) {
        const stay = pair.dep - pair.arr
        if (stay >= STABLE_MIN || pair.overnight) {
          stableCount++
          stables.push([pair.arr, pair.dep])
          // 留置線との出入りの前後は、少しのあいだホームを使う
          if (!pair.open || pair.end) platformTurns.push([pair.arr, pair.arr + 180])
          if (!pair.open || pair.start) platformTurns.push([pair.dep - 300, pair.dep])
          evidence.stable.push({ start: pair.arr, end: pair.dep, label: `${pair.end?.label || "前日から"} → ${pair.start?.label || "翌日へ"}`, dia })
        } else {
          turnCount++
          platformTurns.push([pair.arr, pair.dep])
          evidence.turn.push({ start: pair.arr, end: pair.dep, label: `${pair.end?.label || ""} → ${pair.start?.label || ""}`, dia })
        }
      }
      // 日付をまたぐ留置は、前日分を引いた形でも重ねて数える
      const stableWrapped = stables.flatMap(([start, end]) => [[start, end], [start - DAY, end - DAY]])
      needDown = Math.max(needDown, maxOverlap(down))
      needUp = Math.max(needUp, maxOverlap(up))
      needAll = Math.max(needAll, maxOverlap([...down, ...up, ...platformTurns]))
      needStable = Math.max(needStable, maxOverlap(stableWrapped))
    }

    let downTracks = bucket.servedDown ? Math.max(1, needDown) : 0
    let upTracks = bucket.servedUp ? Math.max(1, needUp) : 0
    let shared = 0
    let review = false
    const hasTurn = turnCount > 0 || stableCount > 0

    if (isTerminal || !bucket.servedDown || !bucket.servedUp) {
      // 終端の駅は上下兼用のホームにする
      shared = Math.max(1, needAll)
      downTracks = 0
      upTracks = 0
      reasons.push(`始発・終着の駅。同時に止まる最大 ${shared} 本 → 上下兼用のホーム ${shared} 線`)
    } else {
      if (needDown > 1) reasons.push(`下りで最大 ${needDown} 本が同時に止まる・通過する`)
      if (needUp > 1) reasons.push(`上りで最大 ${needUp} 本が同時に止まる・通過する`)
      if (hasTurn) {
        shared = Math.max(0, needAll - downTracks - upTracks)
        review = true
        reasons.push(shared > 0
          ? `途中駅で折返しあり（${turnCount + stableCount} 本）→ 折返し用のホーム ${shared} 線`
          : `途中駅で折返しあり（${turnCount + stableCount} 本）。上下どちらかのホームで折り返せる計算`)
      }
    }
    if (overtakeDown + overtakeUp > 0) {
      reasons.push(`停車中に後続が通過・先発（待避）: 下り ${overtakeDown} 回・上り ${overtakeUp} 回`)
    }
    if (needStable > 0) {
      reasons.push(`長く止まる編成（${STABLE_MIN / 60} 分以上・夜間）が最大 ${needStable} 本 → 留置線 ${needStable} 線`)
    }
    if (!reasons.length) reasons.push("待避・折返しなし")

    return {
      index,
      name: station.name || `駅${index + 1}`,
      scaleLabel: stationScaleLabel(station.scale),
      formatLabel: stationFormatLabel(station.timeFormat),
      isTerminal,
      tracks: buildTracks({ down: downTracks, up: upTracks, shared, stabling: needStable }),
      reasons,
      review,
      stats: { needDown, needUp, needAll, needStable, overtakeDown, overtakeUp, turnCount, stableCount },
      evidence,
    }
  })
}

// 提案と同じかどうか（「提案のまま」の判定用）
export function sameTracks(a, b) {
  const pick = list => (list || []).map(track => [track.name, track.dir, track.kind, track.kind === TRACK_KIND.stabling ? (track.capacity || 1) : 0])
  return JSON.stringify(pick(a)) === JSON.stringify(pick(b))
}
