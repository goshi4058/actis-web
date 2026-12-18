// 乗務員の行路の自動生成（画面を持たない純粋な関数だけ）
//
// 1. 列車を運用ごとにつなぎ、「交代できる駅」で区切って乗務の単位（ピース）にする
//    （交代できない駅での折返しは、乗務員がそのまま次の列車に乗る）
// 2. ピースを、乗務区ごとの条件（担当範囲・出勤／退勤できる駅と時間・拘束／乗務／連続乗務の上限・休憩）を
//    守りながらつないで行路にする
//    - 全列車を埋める: 出勤駅から始まるピースを早い順に起点にして、できるだけ多くのピースを詰める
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
  for (const key of ["minConnection", "prepMinutes", "finishMinutes", "maxDutyHours", "maxDriveHours", "maxContinuousHours", "breakMinutes"]) {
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

/**
 * 出発点から、条件を守ってピースを詰める。
 * state: { station, time（この時刻以降に発車できる）, signOn }
 * 戻り値: { pieces, breaks } か null（退勤できる駅で終われない）
 */
function fillDuty({ c, district, state, pool, used, endStations, signOffBy = null, forcedFirst = null }) {
  const breakSet = new Set(c.breakStations.length ? c.breakStations : c.changeStations)
  const chosen = []
  const breaks = []
  let station = state.station
  let time = state.time
  let continuous = 0
  let drive = 0
  const maxDuty = c.maxDutyHours > 0 ? c.maxDutyHours * 60 : Infinity
  const maxDrive = c.maxDriveHours > 0 ? c.maxDriveHours * 60 : Infinity
  const maxContinuous = c.maxContinuousHours > 0 ? c.maxContinuousHours * 60 : Infinity

  const tryPiece = (piece, isFirst) => {
    if (used.has(piece.id) || piece.startStation !== station || !inRange(piece, district)) return null
    const last = chosen[chosen.length - 1]
    const continuing = last && piece.prevId === last.id
    const gap = piece.start - time
    const need = isFirst || continuing ? 0 : c.minConnection
    if (gap < need) return null
    const isBreak = !isFirst && gap >= c.breakMinutes && breakSet.has(station)
    const nextContinuous = (isBreak || isFirst ? 0 : continuous + gap) + (piece.end - piece.start)
    if (nextContinuous > maxContinuous) return null
    if (drive + piece.drive > maxDrive) return null
    const off = piece.end + c.finishMinutes
    if (off - state.signOn > maxDuty) return null
    if (signOffBy !== null && off > signOffBy) return null
    return { isBreak, nextContinuous, continuing }
  }

  const take = (piece, check) => {
    if (check.isBreak) breaks.push({ station, start: time, end: piece.start })
    chosen.push(piece)
    used.add(piece.id)
    continuous = check.nextContinuous
    drive += piece.drive
    station = piece.endStation
    time = piece.end
  }

  if (forcedFirst) {
    const check = tryPiece(forcedFirst, true)
    if (!check) return null
    take(forcedFirst, check)
  }

  for (;;) {
    let best = null
    for (const piece of pool) {
      if (piece.start < time) continue
      const check = tryPiece(piece, chosen.length === 0)
      if (!check) continue
      // 同じ運用の続き（乗ったまま）を最優先、次に早く出る順
      const score = [check.continuing ? 0 : 1, piece.start]
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { piece, check, score }
    }
    if (!best) break
    take(best.piece, best.check)
  }

  // 退勤できる駅で終わるところまで戻す（あとのピースは使わなかったことにする）
  const endSet = new Set(endStations)
  let keep = chosen.length
  while (keep > 0 && !endSet.has(chosen[keep - 1].endStation)) keep--
  for (const piece of chosen.slice(keep)) used.delete(piece.id)
  if (keep === 0) return null
  const pieces = chosen.slice(0, keep)
  const lastEnd = pieces[pieces.length - 1].end
  return { pieces, breaks: breaks.filter(item => item.end <= lastEnd) }
}

function dutySummary(c, district, signOn, result, name) {
  const first = result.pieces[0]
  const last = result.pieces[result.pieces.length - 1]
  const signOff = last.end + c.finishMinutes
  return {
    name,
    district: district.id,
    districtName: district.name,
    signOnStation: first.startStation,
    signOffStation: last.endStation,
    signOn,
    signOff,
    duty: signOff - signOn,
    drive: result.pieces.reduce((sum, piece) => sum + piece.drive, 0),
    pieces: result.pieces,
    breaks: result.breaks,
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
  const pieces = buildPieces(trains, c.changeStations)
  const used = new Set()
  const duties = []
  const warnings = []
  let counter = 0
  const nextName = () => `${c.namePrefix}${++counter}`

  if (!c.districts.length) {
    return { duties, uncovered: pieces.map(piece => ({ piece, reason: "乗務区がありません" })), pieces, stats: stats(trains, pieces, used), warnings: ["乗務区を1つ以上作ってください"] }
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
        state: { station, time: signOn + c.prepMinutes, signOn },
        pool: pieces,
        used,
        endStations: [station],
        signOffBy: signOff !== null ? (signOff < signOn ? signOff + 24 * 60 : signOff) : null,
      })
      if (!result) {
        warnings.push(`枠「${frame.name}」: 条件に合う列車がありませんでした`)
        continue
      }
      duties.push({ ...dutySummary(c, district, signOn, result, frame.name), signOff: signOff ?? result.pieces.at(-1).end + c.finishMinutes, frame: true })
    }
  } else {
    for (const district of c.districts) {
      if (!district.depots.length) {
        warnings.push(`乗務区「${district.name}」: 出勤・退勤できる駅を入れてください`)
        continue
      }
      const from = parseTime(district.signOnFrom)
      const to = parseTime(district.signOnTo)
      const tried = new Set()
      for (;;) {
        const start = pieces.find(piece =>
          !used.has(piece.id) && !tried.has(piece.id) &&
          district.depots.includes(piece.startStation) && inRange(piece, district) &&
          (from === null || piece.start - c.prepMinutes >= from) &&
          (to === null || piece.start - c.prepMinutes <= to))
        if (!start) break
        tried.add(start.id)
        const signOn = start.start - c.prepMinutes
        const result = fillDuty({ c, district, state: { station: start.startStation, time: start.start, signOn }, pool: pieces, used, endStations: district.depots, forcedFirst: start })
        if (result) duties.push(dutySummary(c, district, signOn, result, nextName()))
      }
    }
  }

  const uncovered = pieces.filter(piece => !used.has(piece.id)).map(piece => ({ piece, reason: uncoveredReason(piece, c) }))
  return { duties, uncovered, pieces, stats: stats(trains, pieces, used), warnings }
}

function uncoveredReason(piece, c) {
  const districts = c.districts.filter(district => inRange(piece, district))
  if (!districts.length) return "どの乗務区の担当範囲にも入っていません"
  if (piece.drive > c.maxContinuousHours * 60 && c.maxContinuousHours > 0) return "1回の乗務が連続乗務の上限より長いです（交代できる駅を足してください）"
  return "出勤駅から始まる行路につながりませんでした"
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
  const items = [{ type: "report", station: duty.signOnStation, time: formatTime(duty.signOn) }]
  let breakIndex = 0
  duty.pieces.forEach(piece => {
    while (breakIndex < duty.breaks.length && duty.breaks[breakIndex].end <= piece.start) {
      const item = duty.breaks[breakIndex++]
      items.push({ type: "break", station: item.station, time: formatTime(item.start), endTime: formatTime(item.end) })
    }
    piece.segments.forEach(segment => {
      const stops = stopStations(trainsById.get(segment.trainId))
      const origin = stops[0]?.name
      const destination = stops[stops.length - 1]?.name
      items.push({
        type: "train",
        trainId: segment.trainId,
        trainNo: segment.trainNo,
        startDutyStation: segment.from !== origin ? segment.from : "",
        endDutyStation: segment.to !== destination ? segment.to : "",
      })
    })
  })
  items.push({ type: "finish", station: duty.signOffStation, time: formatTime(duty.signOff) })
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
