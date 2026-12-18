// 乗務員の行路の自動生成（画面を持たない純粋な関数だけ）
//
// 1. 列車を運用ごとにつなぎ、「交代できる駅」で区切って乗務の単位（ピース）にする
//    （交代できない駅での折返しは、乗務員がそのまま次の列車に乗る）
// 2. ピースを、乗務区ごとの条件（担当範囲・出勤／退勤できる駅と時間・拘束／乗務／連続乗務の上限・休憩）を
//    守りながらつないで行路にする
//    - 全列車を埋める: 出勤駅から始まるピースを早い順に起点にして、できるだけ多くのピースを詰める
//      （出勤駅で始まらない・終わらないピースは、ほかの列車に便乗して行き来する）
//    - 枠を埋める: 「〇〇駅 7:00 出勤〜16:00 退勤」のような枠ごとに、入るピースを詰める
// 3. 行路組み立てと同じ形（crewRosters の items）にする
//
// 時刻はすべて分（rosterCalc と同じく 0:00〜3:59 は 24:00〜 扱い）

import { formatTime, parseTime, stopStations } from "../utils/rosterCalc.js"

export const AUTO_DEFAULTS = {
  mode: "cover", // "cover" 全列車を埋める | "frames" 枠を埋める
  districts: [],
  changeStations: [], // 空なら、出勤駅と運用の端の駅
  breakStations: [], // 空なら、交代できる駅
  minConnection: 5,
  prepMinutes: 15, // 出勤から最初の列車の発車まで
  finishMinutes: 10, // 最後の列車の到着から退勤まで
  maxDutyHours: 9,
  maxDriveHours: 7,
  maxContinuousHours: 4,
  breakMinutes: 40,
  frames: [],
  namePrefix: "自動",
  balance: true, // 行路の長さをそろえる（作ったあとに、行路のあいだで乗務を入れ替える）
  targetDriveHours: 0, // 1行路の乗務時間の目安。0 なら列車の量から自動
  minDutyHours: 0, // これより短い行路はなるべく作らない（ほかの行路にまとめる）。0 なら自動
  allowDeadhead: true, // 出勤駅から乗務を始める駅まで・乗務を終えた駅から退勤駅まで、ほかの列車に便乗してよい
  maxDeadheadMinutes: 60, // 1回の便乗の長さの上限（分）。0 なら上限なし
  crossDistrict: "ask", // 短い行路（1本だけ など）を、ほかの乗務区の範囲の列車も使って直す: "off" しない | "ask" 案を出して確認 | "on" そのまま直す
  shortDriveMinutes: 60, // 乗務時間がこれより短い行路（または列車1本だけの行路）を「短い」とみなす
}

// 乗務区: { id, name, depots: [駅], stations: [駅]（空なら全駅）, signOnFrom: "4:30", signOnTo: "" }
// 枠: { name, district, station, signOn: "7:00", signOff: "16:00" }

const list = value => (Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value) : [])
const names = value => list(value).map(item => String(item || "").trim()).filter(Boolean)

export function normalizeConditions(input = {}) {
  const c = { ...AUTO_DEFAULTS, ...input }
  c.districts = list(c.districts).map((district, index) => ({
    id: district.id || `d${index + 1}`,
    name: String(district.name || `乗務区${index + 1}`),
    depots: names(district.depots),
    stations: names(district.stations),
    limited: district.limited ?? names(district.stations).length > 0, // 画面用: 担当範囲を「選んだ駅だけ」にしている
    signOnFrom: district.signOnFrom || "",
    signOnTo: district.signOnTo || "",
  }))
  c.changeStations = names(c.changeStations)
  c.breakStations = names(c.breakStations)
  c.frames = list(c.frames).map((frame, index) => ({
    name: String(frame.name || `${index + 1}`),
    district: frame.district || c.districts[0]?.id || "",
    station: String(frame.station || "").trim(),
    signOn: frame.signOn || "",
    signOff: frame.signOff || "",
  }))
  c.balance = c.balance !== false
  c.allowDeadhead = c.allowDeadhead !== false
  c.crossDistrict = ["off", "ask", "on"].includes(c.crossDistrict) ? c.crossDistrict : AUTO_DEFAULTS.crossDistrict
  for (const key of ["minConnection", "prepMinutes", "finishMinutes", "maxDutyHours", "maxDriveHours", "maxContinuousHours", "breakMinutes", "targetDriveHours", "minDutyHours", "maxDeadheadMinutes", "shortDriveMinutes"]) {
    const value = Number(c[key])
    c[key] = Number.isFinite(value) && value >= 0 ? value : AUTO_DEFAULTS[key]
  }
  return c
}

// ---------------------------------------------------------
// ピース（乗務の単位）
// ---------------------------------------------------------

function operationName(train) {
  const value = String(train?.unyo || "").trim()
  return value && value !== "運用未設定" ? value : ""
}

/** 列車を運用ごとに時刻順に並べる（運用のない列車は1本ずつ） */
export function buildChains(trains) {
  const usable = trains
    .map(train => ({ train, stops: stopStations(train) }))
    .filter(entry => entry.train?.id && entry.stops.length >= 2 && entry.stops[0].departure !== null)
  const byOperation = new Map()
  const chains = []
  for (const entry of usable) {
    const op = operationName(entry.train)
    if (!op) {
      chains.push({ id: `train:${entry.train.id}`, operation: "", entries: [entry] })
      continue
    }
    if (!byOperation.has(op)) byOperation.set(op, [])
    byOperation.get(op).push(entry)
  }
  for (const [op, entries] of byOperation) {
    entries.sort((a, b) => a.stops[0].departure - b.stops[0].departure)
    chains.push({ id: `op:${op}`, operation: op, entries })
  }
  return chains
}

/** 交代できる駅で区切ったピースの一覧 */
export function buildPieces(trains, changeStations) {
  const changeSet = new Set(changeStations)
  const pieces = []
  for (const chain of buildChains(trains)) {
    let current = null
    let previousId = null
    const finish = () => {
      if (!current) return
      current.segments = current.segments.filter(segment => segment.from !== segment.to)
      if (current.segments.length) {
        const first = current.segments[0]
        const last = current.segments[current.segments.length - 1]
        const piece = {
          id: `${chain.id}#${pieces.length}`,
          chain: chain.id,
          operation: chain.operation,
          prevId: previousId,
          startStation: first.from,
          endStation: last.to,
          start: first.start,
          end: last.end,
          drive: current.segments.reduce((sum, segment) => sum + Math.max(0, segment.end - segment.start), 0),
          segments: current.segments,
          stations: [...new Set(current.segments.flatMap(segment => segment.stations))],
        }
        pieces.push(piece)
        previousId = piece.id
      }
      current = null
    }
    const startSegment = (train, stop) => ({
      trainId: String(train.id),
      trainNo: String(train.trainNo || ""),
      from: stop.name,
      to: stop.name,
      start: stop.departure,
      end: stop.departure,
      stations: [stop.name],
      first: true,
    })
    chain.entries.forEach(({ train, stops }, trainIndex) => {
      stops.forEach((stop, index) => {
        const isLast = index === stops.length - 1
        if (index === 0) {
          // 列車の始発: 運用の最初か、交代できる駅なら区切る。そうでなければ乗務員はそのまま乗り継ぐ
          if (!current || (trainIndex > 0 && changeSet.has(stop.name))) {
            finish()
            current = { segments: [] }
          }
          current.segments.push(startSegment(train, stop))
          return
        }
        const segment = current.segments[current.segments.length - 1]
        segment.to = stop.name
        segment.end = stop.arrival ?? stop.departure
        if (segment.end < segment.start) segment.end += 24 * 60
        segment.stations.push(stop.name)
        if (!isLast && changeSet.has(stop.name)) {
          // 途中駅での交代
          finish()
          current = { segments: [{ ...startSegment(train, stop), first: false }] }
        }
      })
    })
    finish()
  }
  return pieces.sort((a, b) => a.start - b.start)
}

// ---------------------------------------------------------
// 行路をつくる
// ---------------------------------------------------------

function inRange(piece, district) {
  if (!district.stations.length) return true
  const allowed = new Set(district.stations)
  return piece.stations.every(name => allowed.has(name))
}

// ---------------------------------------------------------
// 便乗（乗務せずに客として移動する）
// ---------------------------------------------------------

/** 駅から駅へ直通で乗れる列車: "発駅>着駅" → [{ trainId, trainNo, from, to, start, end }]（発時刻順） */
export function buildRides(trains) {
  const rides = new Map()
  for (const train of trains) {
    if (!train?.id) continue
    const stops = stopStations(train)
    for (let i = 0; i < stops.length - 1; i++) {
      const start = stops[i].departure
      if (start === null) continue
      for (let j = i + 1; j < stops.length; j++) {
        let end = stops[j].arrival ?? stops[j].departure
        if (end === null) continue
        if (end < start) end += 24 * 60
        const key = `${stops[i].name}>${stops[j].name}`
        if (!rides.has(key)) rides.set(key, [])
        rides.get(key).push({ trainId: String(train.id), trainNo: String(train.trainNo || ""), from: stops[i].name, to: stops[j].name, start, end })
      }
    }
  }
  rides.forEach(items => items.sort((x, y) => x.start - y.start))
  return rides
}

// 駅ごとに、直通で行ける駅・直通で来られる駅
function rideGraph(rides) {
  const to = new Map()
  const from = new Map()
  for (const key of rides.keys()) {
    const [a, b] = key.split(">")
    if (!to.has(a)) to.set(a, new Set())
    if (!from.has(b)) from.set(b, new Set())
    to.get(a).add(b)
    from.get(b).add(a)
  }
  return { to, from }
}

const journey = legs => ({ legs, from: legs[0].from, to: legs[legs.length - 1].to, start: legs[0].start, end: legs[legs.length - 1].end })
const journeyOk = (c, item) => c.maxDeadheadMinutes <= 0 || item.end - item.start <= c.maxDeadheadMinutes

// a から b へ、arriveBy までに着いて departAfter 以降に出る列車のうち、いちばん遅く出るもの
function latestRide(c, a, b, departAfter, arriveBy) {
  let best = null
  for (const ride of c.rides?.get(`${a}>${b}`) || []) {
    if (ride.start < departAfter) continue
    if (ride.start > arriveBy) break
    if (ride.end <= arriveBy && (!best || ride.start > best.start)) best = ride
  }
  return best
}

// a から b へ、departAfter 以降に出る列車のうち、いちばん早く着くもの
function earliestRide(c, a, b, departAfter) {
  let best = null
  for (const ride of c.rides?.get(`${a}>${b}`) || []) {
    if (ride.start < departAfter) continue
    if (best && ride.start >= best.end) break
    if (!best || ride.end < best.end) best = ride
  }
  return best
}

/**
 * 出勤できる駅のどれかから to まで便乗する（直通か、途中で1回乗り換え）。
 * arriveBy までに着き、なるべく遅く出るもの（拘束が短い）
 */
function rideIn(c, fromStations, to, arriveBy, departAfter) {
  if (!c.rides) return null
  let best = null
  const consider = legs => {
    const item = journey(legs)
    if (journeyOk(c, item) && (!best || item.start > best.start || (item.start === best.start && legs.length < best.legs.length))) best = item
  }
  for (const from of fromStations) {
    if (from === to) continue
    const direct = latestRide(c, from, to, departAfter, arriveBy)
    if (direct) consider([direct])
    for (const mid of c.rideGraph.from.get(to) || []) {
      if (mid === from || !c.rideGraph.to.get(from)?.has(mid)) continue
      const second = latestRide(c, mid, to, departAfter, arriveBy)
      if (!second) continue
      const first = latestRide(c, from, mid, departAfter, second.start - c.minConnection)
      if (first) consider([first, second])
    }
  }
  return best
}

/** from から退勤できる駅のどれかへ便乗する（直通か、途中で1回乗り換え）。いちばん早く着くもの */
function rideOut(c, from, toStations, departAfter) {
  if (!c.rides) return null
  let best = null
  const consider = legs => {
    const item = journey(legs)
    if (journeyOk(c, item) && (!best || item.end < best.end || (item.end === best.end && legs.length < best.legs.length))) best = item
  }
  for (const to of toStations) {
    if (from === to) continue
    const direct = earliestRide(c, from, to, departAfter)
    if (direct) consider([direct])
    for (const mid of c.rideGraph.to.get(from) || []) {
      if (mid === to || !c.rideGraph.from.get(to)?.has(mid)) continue
      const first = earliestRide(c, from, mid, departAfter)
      if (!first) continue
      const second = earliestRide(c, mid, to, first.end + c.minConnection)
      if (second) consider([first, second])
    }
  }
  return best
}

// ---------------------------------------------------------
// 行路を確かめる・詰める・ならす
// ---------------------------------------------------------

/**
 * ピースの並びが1つの行路として成り立つか確かめ、便乗・休憩・時間を計算する。成り立たなければ null。
 * 乗務を始める・終える駅が出勤・退勤できる駅でなければ、便乗でつなぐ（allowDeadhead のとき）。
 * options:
 *   startStations / endStations  出勤・退勤できる駅
 *   openEnd     まだ詰めている途中（退勤できる駅で終わっていなくてよい）
 *   signOnMin   これより前に出勤しない（枠）
 *   signOffBy   これより後に退勤しない（枠）
 *   signOnWindow 乗務区の出勤時間帯を守る
 */
export function checkDuty(c, district, pieces, { startStations = district.depots, endStations = district.depots, openEnd = false, signOnMin = null, signOffBy = null, signOnWindow = true } = {}) {
  if (!pieces.length) return null
  const breakSet = new Set(c.breakStations.length ? c.breakStations : c.changeStations)
  const maxDuty = c.maxDutyHours > 0 ? c.maxDutyHours * 60 : Infinity
  const maxDrive = c.maxDriveHours > 0 ? c.maxDriveHours * 60 : Infinity
  const maxContinuous = c.maxContinuousHours > 0 ? c.maxContinuousHours * 60 : Infinity
  const first = pieces[0]
  const last = pieces[pieces.length - 1]
  if (!pieces.every(piece => inRange(piece, district))) return null

  // 出勤と、乗務を始める駅までの便乗
  let deadheadIn = null
  let signOn = first.start - c.prepMinutes
  const earliest = signOnMin ?? -Infinity
  if (!startStations.includes(first.startStation)) {
    if (!c.allowDeadhead) return null
    deadheadIn = rideIn(c, startStations, first.startStation, first.start - c.minConnection, earliest + c.prepMinutes)
    if (!deadheadIn) return null
    signOn = deadheadIn.start - c.prepMinutes
  } else if (signOn < earliest) {
    return null
  }
  if (signOnWindow) {
    const from = parseTime(district.signOnFrom)
    const to = parseTime(district.signOnTo)
    if ((from !== null && signOn < from) || (to !== null && signOn > to)) return null
  }

  const breaks = []
  const links = [null] // links[i]: pieces[i-1] から pieces[i] の駅へ移る便乗（同じ駅なら null）
  let continuous = 0
  let drive = first.drive
  // 待ち時間: 休憩できる駅で十分長ければ休憩（連続乗務をリセット）、そうでなければ連続に数える
  const wait = (station, start, end) => {
    if (end - start >= c.breakMinutes && breakSet.has(station)) {
      breaks.push({ station, start, end })
      continuous = 0
    } else {
      continuous += end - start
    }
  }
  // 便乗も連続して働いている時間に数える
  const ride = item => {
    item.legs.forEach((leg, index) => {
      if (index > 0) wait(leg.from, item.legs[index - 1].end, leg.start)
      continuous += leg.end - leg.start
    })
  }
  if (deadheadIn) {
    ride(deadheadIn)
    wait(first.startStation, deadheadIn.end, first.start)
  }
  continuous += first.end - first.start
  if (continuous > maxContinuous) return null
  for (let i = 1; i < pieces.length; i++) {
    const previous = pieces[i - 1]
    const piece = pieces[i]
    if (piece.startStation === previous.endStation) {
      const gap = piece.start - previous.end
      const need = piece.prevId === previous.id ? 0 : c.minConnection
      if (gap < need) return null
      wait(piece.startStation, previous.end, piece.start)
      // 同じ列車の途中で区切っただけなら、停車時間も乗務時間に数える（行路組み立てと同じ数え方）
      if (piece.segments[0]?.trainId === previous.segments[previous.segments.length - 1]?.trainId) drive += gap
      links.push(null)
    } else {
      // 別の駅から始まるピース: 便乗で送り込む
      if (!c.allowDeadhead) return null
      const move = rideOut(c, previous.endStation, [piece.startStation], previous.end + c.minConnection)
      if (!move || move.end > piece.start - c.minConnection) return null
      wait(previous.endStation, previous.end, move.start)
      ride(move)
      wait(piece.startStation, move.end, piece.start)
      links.push(move)
    }
    if (continuous > maxContinuous) return null
    continuous += piece.end - piece.start
    drive += piece.drive
    if (continuous > maxContinuous || drive > maxDrive) return null
  }

  // 退勤と、乗務を終えた駅から退勤駅までの便乗
  let deadheadOut = null
  let signOff = last.end + c.finishMinutes
  if (!openEnd && !endStations.includes(last.endStation)) {
    if (!c.allowDeadhead) return null
    deadheadOut = rideOut(c, last.endStation, endStations, last.end + c.minConnection)
    if (!deadheadOut) return null
    signOff = deadheadOut.end + c.finishMinutes
  }
  if (signOff - signOn > maxDuty) return null
  if (signOffBy !== null && signOff > signOffBy) return null
  return {
    pieces,
    breaks,
    signOn,
    signOff,
    drive,
    duty: signOff - signOn,
    deadheadIn,
    deadheadOut,
    links,
    signOnStation: deadheadIn ? deadheadIn.from : first.startStation,
    signOffStation: deadheadOut ? deadheadOut.to : last.endStation,
  }
}

/**
 * 条件を守ってピースを詰めて1つの行路にする。options は checkDuty と同じ。
 * 戻り値: checkDuty の結果か null（どう詰めても退勤までつながらない）
 */
function fillDuty({ c, district, pool, used, options, forcedFirst = null, target = 0 }) {
  const chosen = []
  const open = { ...options, openEnd: true }
  if (forcedFirst) {
    if (used.has(forcedFirst.id) || !checkDuty(c, district, [forcedFirst], open)) return null
    chosen.push(forcedFirst)
  }
  let drive = chosen.reduce((sum, piece) => sum + piece.drive, 0)

  for (;;) {
    // 目安の乗務時間に届いていて、ここで退勤できるなら終える（長さをそろえるため）
    if (target > 0 && chosen.length && drive >= target && checkDuty(c, district, chosen, options)) break
    const last = chosen[chosen.length - 1]
    let best = null
    for (const piece of pool) {
      if (used.has(piece.id) || chosen.includes(piece)) continue
      if (last && piece.start < last.end) continue
      if (last && piece.startStation !== last.endStation && !c.allowDeadhead) continue
      const continuing = last && piece.prevId === last.id
      // 早く出るものほどよいので、いまの候補より遅いものは調べない（乗ったままの続きは別）
      if (best && piece.start > best.score[1] && !continuing) continue
      const check = checkDuty(c, district, [...chosen, piece], open)
      if (!check) continue
      // 便乗が要るものは、その分だけ遅く出るものとして比べる（同じ駅で待てる列車を優先）
      const move = last ? check.links[check.links.length - 1] : check.deadheadIn
      const effective = piece.start + (move ? move.end - move.start + 20 : 0)
      const score = [continuing ? 0 : 1, effective]
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { piece, score }
    }
    if (!best) break
    chosen.push(best.piece)
    drive += best.piece.drive
  }

  // 退勤できる（そのまま、または便乗で戻れる）ところまで戻す
  for (let keep = chosen.length; keep > 0; keep--) {
    const result = checkDuty(c, district, chosen.slice(0, keep), options)
    if (result) {
      result.pieces.forEach(piece => used.add(piece.id))
      return result
    }
  }
  return null
}

// ならし具合の点（小さいほどよい）: 行路の数を最優先に減らし、次に長さのばらつき・短すぎる行路を減らす
function balanceScore(duties, minDuty) {
  if (!duties.length) return 0
  const lengths = duties.map(duty => duty.duty)
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length
  const spread = lengths.reduce((sum, value) => sum + (value - mean) ** 2, 0)
  const short = lengths.reduce((sum, value) => sum + Math.max(0, minDuty - value) ** 2, 0)
  return duties.length * 1e9 + short * 4 + spread
}

/**
 * 作った行路をならす（全列車を埋めるとき）。
 * - 短い行路を、つながるほかの行路にまるごとまとめる
 * - 続けて乗り継げる2つの行路のあいだで、境目のピースを1〜3つ移す
 * - 行路に入らなかったピースを、つながる行路の途中・前後に入れる
 */
export function improveDuties(c, duties, leftover) {
  const minDuty = c.minDutyHours > 0 ? c.minDutyHours * 60 : 0
  let current = duties.map(duty => ({ ...duty }))
  const rest = [...leftover]
  const rebuild = (duty, pieces) => {
    const result = checkDuty(c, duty.districtObj, pieces)
    return result ? { ...duty, ...result } : null
  }

  // 入らなかったピースを差し込む
  for (let i = rest.length - 1; i >= 0; i--) {
    const piece = rest[i]
    let placed = false
    for (let d = 0; d < current.length && !placed; d++) {
      const duty = current[d]
      for (let at = 0; at <= duty.pieces.length && !placed; at++) {
        const pieces = [...duty.pieces.slice(0, at), piece, ...duty.pieces.slice(at)]
        const next = rebuild(duty, pieces)
        if (next) { current[d] = next; rest.splice(i, 1); placed = true }
      }
    }
  }

  // 短すぎる行路の目安: 指定がなければ平均の 3/4
  const mean = current.length ? current.reduce((sum, duty) => sum + duty.duty, 0) / current.length : 0
  const target = minDuty || mean * 0.75
  let score = balanceScore(current, target)
  for (let round = 0; round < 300; round++) {
    let best = null
    const consider = candidate => {
      const value = balanceScore(candidate, target)
      if (value < score - 1e-6 && (!best || value < best.value)) best = { value, duties: candidate }
    }
    for (let a = 0; a < current.length; a++) {
      for (let b = 0; b < current.length; b++) {
        if (a === b) continue
        const x = current[a]
        const y = current[b]
        if (x.district !== y.district) continue
        // y を丸ごと x のあとにつなぐ
        if (x.pieces.at(-1).end <= y.pieces[0].start) {
          const merged = rebuild(x, [...x.pieces, ...y.pieces])
          if (merged) consider(current.map((duty, i) => (i === a ? merged : duty)).filter((_, i) => i !== b))
        }
        // x の最後の k ピースを y の頭へ / y の頭の k ピースを x の最後へ
        for (let k = 1; k <= 3; k++) {
          if (x.pieces.length > k && x.pieces.at(-1).end <= y.pieces[0].start) {
            const nx = rebuild(x, x.pieces.slice(0, -k))
            const ny = nx && rebuild(y, [...x.pieces.slice(-k), ...y.pieces])
            if (nx && ny) consider(current.map((duty, i) => (i === a ? nx : i === b ? ny : duty)))
          }
          if (y.pieces.length > k && x.pieces.at(-1).end <= y.pieces[0].start) {
            const nx = rebuild(x, [...x.pieces, ...y.pieces.slice(0, k)])
            const ny = nx && rebuild(y, y.pieces.slice(k))
            if (nx && ny) consider(current.map((duty, i) => (i === a ? nx : i === b ? ny : duty)))
          }
        }
      }
    }
    if (!best) break
    current = best.duties
    score = best.value
  }
  return { duties: current, leftover: rest }
}

function dutySummary(district, result, name) {
  return {
    ...result,
    name,
    district: district.id,
    districtName: district.name,
    districtObj: district,
  }
}

/**
 * 行路を作る。trains は ACTIS の列車（id・trainNo・unyo・stations）
 * 戻り値: { duties, uncovered: [{ piece, reason }], pieces, stats }
 */
export function generateRosters(trains, conditions) {
  const c = normalizeConditions(conditions)
  const depots = [...new Set(c.districts.flatMap(district => district.depots))]
  if (!c.changeStations.length) {
    // 交代できる駅の指定がなければ、出勤駅と運用の端の駅
    const ends = new Set(depots)
    for (const chain of buildChains(trains)) {
      ends.add(chain.entries[0].stops[0].name)
      const lastStops = chain.entries[chain.entries.length - 1].stops
      ends.add(lastStops[lastStops.length - 1].name)
    }
    c.changeStations = [...ends]
  }
  // 担当範囲の端の駅（範囲の外の駅と隣り合う駅）でも交代できるようにする（本線と支線をまたぐ列車など）
  const autoChange = []
  for (const district of c.districts) {
    if (!district.stations.length) continue
    const inside = new Set(district.stations)
    for (const train of trains) {
      const stops = stopStations(train)
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1].name
        const b = stops[i].name
        if (inside.has(a) === inside.has(b)) continue
        const edge = inside.has(a) ? a : b
        if (!c.changeStations.includes(edge) && !autoChange.includes(edge)) autoChange.push(edge)
      }
    }
  }
  c.changeStations = [...c.changeStations, ...autoChange]
  const pieces = buildPieces(trains, c.changeStations)
  c.rides = c.allowDeadhead ? buildRides(trains) : null
  c.rideGraph = c.rides ? rideGraph(c.rides) : null
  const used = new Set()
  const duties = []
  const warnings = []
  let counter = 0
  const nextName = () => `${c.namePrefix}${++counter}`

  if (!c.districts.length) {
    return { duties, uncovered: pieces.map(piece => ({ piece, reason: "乗務区がありません" })), pieces, stats: stats(trains, pieces, used), warnings: ["乗務区を1つ以上作ってください"], proposals: [], applied: [] }
  }

  if (c.mode === "frames") {
    const frames = [...c.frames].sort((a, b) => (parseTime(a.signOn) ?? 0) - (parseTime(b.signOn) ?? 0))
    for (const frame of frames) {
      const district = c.districts.find(item => item.id === frame.district) || c.districts[0]
      const signOn = parseTime(frame.signOn)
      const signOff = parseTime(frame.signOff)
      const station = frame.station || district.depots[0] || ""
      if (signOn === null || !station) {
        warnings.push(`枠「${frame.name}」: 出勤の駅と時刻を入れてください`)
        continue
      }
      const result = fillDuty({
        c,
        district,
        pool: pieces,
        used,
        options: {
          startStations: [station],
          endStations: [station],
          signOnMin: signOn,
          signOffBy: signOff !== null ? (signOff < signOn ? signOff + 24 * 60 : signOff) : null,
          signOnWindow: false,
        },
      })
      if (!result) {
        warnings.push(`枠「${frame.name}」: 条件に合う列車がありませんでした`)
        continue
      }
      // 枠の出勤・退勤時刻をそのまま使う
      const frameOff = signOff !== null ? (signOff < signOn ? signOff + 24 * 60 : signOff) : result.signOff
      duties.push({ ...dutySummary(district, result, frame.name), signOn, signOff: frameOff, duty: frameOff - signOn, frame: true })
    }
  } else {
    // 1回目: 目安なしで詰めて行路の数を見る → 2回目: 乗務時間の目安を決めてそろえながら詰める
    const runCover = target => {
      used.clear()
      const list = []
      for (const district of c.districts) {
        if (!district.depots.length) continue
        // 1巡目: 出勤駅から始まるピースを起点に / 2巡目: 残ったピースを、便乗して行って始める
        for (const viaRide of c.allowDeadhead ? [false, true] : [false]) {
          const tried = new Set()
          for (;;) {
            const start = pieces.find(piece =>
              !used.has(piece.id) && !tried.has(piece.id) &&
              (viaRide || district.depots.includes(piece.startStation)) &&
              checkDuty(c, district, [piece], { openEnd: true }))
            if (!start) break
            tried.add(start.id)
            const result = fillDuty({ c, district, pool: pieces, used, options: {}, forcedFirst: start, target })
            if (result) list.push(dutySummary(district, result, ""))
          }
        }
      }
      return list
    }
    c.districts.filter(district => !district.depots.length).forEach(district => warnings.push(`乗務区「${district.name}」: 出勤・退勤できる駅を入れてください`))
    let built = runCover(0)
    if (c.balance && built.length > 1) {
      // 目安なし・目安あり（乗務時間の平均）の両方を作ってならし、行路が少なく・長さがそろっている方を使う
      const totalDrive = built.reduce((sum, duty) => sum + duty.drive, 0)
      const target = c.targetDriveHours > 0 ? c.targetDriveHours * 60 : totalDrive / built.length
      const minDuty = c.minDutyHours > 0 ? c.minDutyHours * 60 : 0
      const candidates = []
      const finishCandidate = list => {
        const improved = improveDuties(c, list, pieces.filter(piece => !used.has(piece.id)))
        candidates.push({ duties: improved.duties, covered: improved.duties.reduce((sum, duty) => sum + duty.pieces.length, 0) })
      }
      finishCandidate(built)
      finishCandidate(runCover(target))
      if (c.targetDriveHours <= 0) finishCandidate(runCover(target * 1.15))
      const maxCovered = Math.max(...candidates.map(item => item.covered))
      const lengths = candidates.filter(item => item.covered === maxCovered)
      const meanOf = list => list.reduce((sum, duty) => sum + duty.duty, 0) / list.length
      const pick = lengths.sort((a, b) => balanceScore(a.duties, minDuty || meanOf(a.duties) * 0.75) - balanceScore(b.duties, minDuty || meanOf(b.duties) * 0.75))[0]
      built = pick.duties
      used.clear()
      built.forEach(duty => duty.pieces.forEach(piece => used.add(piece.id)))
    }
    built.sort((a, b) => a.signOn - b.signOn || a.district.localeCompare(b.district))
    built.forEach(duty => duties.push({ ...duty, name: nextName() }))
  }
  const base = finishResult({ c, trains, pieces, duties, warnings, autoChange })
  if (c.mode !== "cover" || c.crossDistrict === "off" || c.districts.length < 2) return base
  base.proposals = proposeCrossings(c, base.duties, base.uncovered.map(item => item.piece))
  // "on" はすべての案をそのまま使う
  return c.crossDistrict === "on" ? applyCrossings(base, base.proposals.map(item => item.id)) : base
}

function finishResult({ c, trains, pieces, duties, warnings, autoChange, proposals = [], applied = [] }) {
  const used = new Set(duties.flatMap(duty => duty.pieces.map(piece => piece.id)))
  const uncovered = pieces.filter(piece => !used.has(piece.id)).map(piece => ({ piece, reason: uncoveredReason(piece, c) }))
  return { duties, uncovered, pieces, stats: stats(trains, pieces, used), warnings, autoChange, proposals, applied, c, trains }
}

// ---------------------------------------------------------
// 乗務区またぎ（短い行路を直す案）
// ---------------------------------------------------------

const trainCountOf = duty => new Set(duty.pieces.flatMap(piece => piece.segments.map(segment => segment.trainId))).size

/** 列車1本だけ、または乗務時間が短すぎる行路 */
export function isShortDuty(c, duty) {
  return !duty.frame && (trainCountOf(duty) <= 1 || duty.drive < c.shortDriveMinutes)
}

// 乗務区の範囲を、どれかの乗務区が担当している駅まで広げたもの
function widenedDistrict(c, district) {
  const stations = c.districts.some(item => !item.stations.length) ? [] : [...new Set(c.districts.flatMap(item => item.stations))]
  return { ...district, stations }
}

const pieceLabel = piece => `${piece.segments.map(segment => segment.trainNo).join("・")} ${piece.startStation}→${piece.endStation}`

function withCrossed(duty, result) {
  const crossed = result.pieces.filter(piece => !inRange(piece, duty.districtObj)).map(piece => piece.id)
  return { ...duty, ...result, crossed }
}

/**
 * 短い行路ごとに、乗務区をまたいで直す案を1つずつ作る（1つの行路は1つの案にしか出ない）。
 *   merge:  短い行路の乗務を、ほかの乗務区の行路にまとめる（短い行路はなくなる）
 *   extend: 短い行路に、入らなかった乗務や、ほかの乗務区の行路の最初・最後の乗務を足す
 * 案: { id, kind, duty, summary, crossed: [説明], changes: [[行路名, 新しい行路 | null]] }
 */
export function proposeCrossings(c, duties, uncoveredPieces) {
  const touched = new Set()
  const proposals = []
  const target = c.targetDriveHours > 0
    ? c.targetDriveHours * 60
    : duties.length ? duties.reduce((sum, duty) => sum + duty.drive, 0) / duties.length : 0
  const shortOnes = duties.filter(duty => isShortDuty(c, duty)).sort((a, b) => a.drive - b.drive)

  for (const duty of shortOnes) {
    if (touched.has(duty.name)) continue

    // 1) ほかの乗務区の行路にまとめる（拘束の増えがいちばん少ないもの）
    let merge = null
    for (const host of duties) {
      if (host === duty || host.district === duty.district || host.frame || touched.has(host.name)) continue
      const merged = [...host.pieces, ...duty.pieces].sort((a, b) => a.start - b.start)
      const result = checkDuty(c, widenedDistrict(c, host.districtObj), merged)
      if (result && (!merge || result.duty - host.duty < merge.cost)) merge = { host, result, cost: result.duty - host.duty }
    }
    if (merge) {
      const next = withCrossed(merge.host, merge.result)
      touched.add(duty.name)
      touched.add(merge.host.name)
      proposals.push({
        id: `merge:${duty.name}`,
        kind: "merge",
        duty: duty.name,
        summary: `${duty.name}（${trainCountOf(duty)}本）の乗務を、${merge.host.districtName}の${merge.host.name}にまとめる（${duty.name}はなくなる）`,
        crossed: duty.pieces.map(pieceLabel),
        changes: [[duty.name, null], [merge.host.name, next]],
      })
      continue
    }

    // 2) 範囲を広げて乗務を足す（入らなかった乗務を優先、ほかの乗務区の行路の端の乗務も使う）
    const wide = widenedDistrict(c, duty.districtObj)
    let pieces = [...duty.pieces]
    let current = null
    const taken = new Set()
    const donors = new Map() // 行路名 → 残りのピース
    for (let round = 0; round < 8; round++) {
      if (current && current.drive >= target) break
      const candidates = uncoveredPieces.filter(piece => !taken.has(piece.id)).map(piece => ({ piece, donor: null }))
      for (const other of duties) {
        if (other === duty || other.district === duty.district || other.frame || touched.has(other.name)) continue
        const rest = donors.get(other.name) || other.pieces
        if (rest.length < 2) continue
        candidates.push({ piece: rest[0], donor: other }, { piece: rest[rest.length - 1], donor: other })
      }
      let best = null
      for (const candidate of candidates) {
        const next = [...pieces, candidate.piece].sort((a, b) => a.start - b.start)
        const result = checkDuty(c, wide, next)
        if (!result) continue
        let donorResult = null
        if (candidate.donor) {
          const rest = (donors.get(candidate.donor.name) || candidate.donor.pieces).filter(piece => piece !== candidate.piece)
          donorResult = checkDuty(c, candidate.donor.districtObj, rest)
          // 移したせいで相手の行路が短くなるなら使わない
          if (!donorResult || isShortDuty(c, { ...candidate.donor, ...donorResult })) continue
        }
        const score = result.drive + (candidate.donor ? 0 : 30)
        if (!best || score > best.score) best = { ...candidate, result, donorResult, score }
      }
      if (!best) break
      pieces = best.result.pieces
      current = best.result
      if (best.donor) donors.set(best.donor.name, best.donorResult.pieces)
      else taken.add(best.piece.id)
    }
    if (!current || current.drive <= duty.drive) continue
    const changes = [[duty.name, withCrossed(duty, current)]]
    donors.forEach((rest, name) => {
      const donor = duties.find(item => item.name === name)
      changes.push([name, { ...donor, ...checkDuty(c, donor.districtObj, rest) }])
      touched.add(name)
    })
    touched.add(duty.name)
    const added = current.pieces.filter(piece => !duty.pieces.includes(piece))
    proposals.push({
      id: `extend:${duty.name}`,
      kind: "extend",
      duty: duty.name,
      summary: `${duty.name}（${trainCountOf(duty)}本）に、ほかの乗務区の範囲の乗務を${added.length}つ足す（乗務 ${Math.round(duty.drive)}分 → ${Math.round(current.drive)}分）` +
        (donors.size ? `。${[...donors.keys()].join("・")}からも移す` : ""),
      crossed: added.filter(piece => !inRange(piece, duty.districtObj)).map(pieceLabel),
      changes,
    })
  }
  return proposals
}

/** 選んだ案を使った結果を作り直す */
export function applyCrossings(result, ids) {
  const chosen = (result.proposals || []).filter(item => ids.includes(item.id))
  let duties = [...result.duties]
  for (const proposal of chosen) {
    for (const [name, next] of proposal.changes) {
      duties = next ? duties.map(duty => (duty.name === name ? next : duty)) : duties.filter(duty => duty.name !== name)
    }
  }
  return finishResult({ ...result, duties, proposals: result.proposals, applied: chosen.map(item => item.id) })
}

function uncoveredReason(piece, c) {
  const districts = c.districts.filter(district => inRange(piece, district))
  if (!districts.length) return "どの乗務区の担当範囲にも入っていません"
  if (!c.allowDeadhead && !districts.some(district => district.depots.includes(piece.startStation))) return "出勤駅から始まらず、便乗もしない設定です"
  if (piece.drive > c.maxContinuousHours * 60 && c.maxContinuousHours > 0) return "1回の乗務が連続乗務の上限より長いです（交代できる駅を足してください）"
  return c.allowDeadhead ? "出勤駅からも便乗でもつながりませんでした（便乗の上限を延ばすか、出勤駅を足してください）" : "出勤駅から始まる行路につながりませんでした"
}

function stats(trains, pieces, used) {
  const trainPieces = new Map()
  pieces.forEach(piece => piece.segments.forEach(segment => {
    if (!trainPieces.has(segment.trainId)) trainPieces.set(segment.trainId, [])
    trainPieces.get(segment.trainId).push(piece.id)
  }))
  let covered = 0
  let partial = 0
  for (const ids of trainPieces.values()) {
    const done = ids.filter(id => used.has(id)).length
    if (done === ids.length) covered++
    else if (done > 0) partial++
  }
  return { trains: trainPieces.size, covered, partial, pieces: pieces.length, usedPieces: used.size }
}

// ---------------------------------------------------------
// 行路組み立ての形にする
// ---------------------------------------------------------

/** 1つの行路を crewRosters の形に（下書き） */
export function dutyToRoster(duty, trainsById, now = Date.now()) {
  const rideItem = ride => {
    const stops = stopStations(trainsById.get(ride.trainId))
    return {
      type: "train",
      trainId: ride.trainId,
      trainNo: ride.trainNo,
      startDutyStation: ride.from !== stops[0]?.name ? ride.from : "",
      endDutyStation: ride.to !== stops[stops.length - 1]?.name ? ride.to : "",
      deadhead: true,
    }
  }
  // 時刻順に並べる（同じ時刻なら入れた順）
  const events = []
  const add = (time, item) => events.push({ time, order: events.length, item })
  duty.deadheadIn?.legs.forEach(ride => add(ride.start, rideItem(ride)))
  duty.pieces.forEach((piece, index) => {
    duty.links?.[index]?.legs.forEach(ride => add(ride.start, rideItem(ride)))
    piece.segments.forEach(segment => {
      const stops = stopStations(trainsById.get(segment.trainId))
      // 同じ列車の続き（途中の交代できる駅で区切っただけ）は1つの項目にまとめる
      const last = events[events.length - 1]?.item
      if (last && last.type === "train" && !last.deadhead && last.trainId === segment.trainId && last.endDutyStation === segment.from && !duty.breaks.some(item => item.end === segment.start)) {
        last.endDutyStation = segment.to !== stops[stops.length - 1]?.name ? segment.to : ""
        return
      }
      add(segment.start, {
        type: "train",
        trainId: segment.trainId,
        trainNo: segment.trainNo,
        startDutyStation: segment.from !== stops[0]?.name ? segment.from : "",
        endDutyStation: segment.to !== stops[stops.length - 1]?.name ? segment.to : "",
        ...(duty.crossed?.includes(piece.id) ? { crossDistrict: true } : {}),
      })
    })
  })
  duty.breaks.forEach(item => add(item.start, { type: "break", station: item.station, time: formatTime(item.start), endTime: formatTime(item.end) }))
  duty.deadheadOut?.legs.forEach(ride => add(ride.start, rideItem(ride)))
  events.sort((x, y) => x.time - y.time || x.order - y.order)
  const items = [
    { type: "report", station: duty.signOnStation, time: formatTime(duty.signOn) },
    ...events.map(event => event.item),
    { type: "finish", station: duty.signOffStation, time: formatTime(duty.signOff) },
  ]
  return {
    name: duty.name,
    group: duty.districtName,
    crewType: "乗務員",
    items,
    draft: true,
    generated: { at: now, mode: duty.frame ? "frames" : "cover" },
    createdAt: now,
    updatedAt: now,
  }
}
