// TrACTIS: 運用・運番・入換と、線のふさがり（重なり・留置線の容量）の判定
//
// 運用 = { id, no(運番), items: [{ t: "r", key } | { t: "x", station, dep, arr, from, to, num }] }
//   t "r" は列車、t "x" は入換（出区・入区・番線の移動）。from / to はその駅の番線リストの何番目か。
// 旧 OuDia には運用がないので、同じ駅で終着 → 始発（最低折返し時間以上）を時刻順につないで推測する。

import { TRACK_KIND, STABLE_MIN, DAY, DAY_START } from "./trackProposal.js"
import { trainsOf, findTrain, clock } from "./trainModel.js"
import { isPlatform, dirFits } from "./trackAssign.js"

export const MIN_TURN = 3 * 60
const PASS_HALF = 15
const MIN_DWELL = 30
const PREP = 120
const DAY_END = DAY_START + DAY
const SHUNT_GAP = 3 * 60 // 着いてから入区・出区してから発車まで
const SHUNT_RUN = 2 * 60 // 入換にかかる時間

let idCounter = 0
export function newOpId() {
  idCounter += 1
  return `op${Date.now().toString(36)}${idCounter}`
}

export function padNo(index, total) {
  return String(index + 1).padStart(Math.max(2, String(total).length), "0")
}

export function opTrains(op) {
  return op.items.filter(item => item.t === "r").map(item => item.key)
}

/**
 * 運用を推測する（ダイヤ1つ分）。
 */
export function inferOperations(model, dia, minTurn = MIN_TURN) {
  const trains = trainsOf(model, dia)
  const next = new Map()
  const hasPrev = new Set()
  const ends = [...trains].sort((a, b) => a.end - b.end)
  for (const train of ends) {
    let best = null
    for (const candidate of trains) {
      if (candidate === train || hasPrev.has(candidate.key)) continue
      if (candidate.first.station !== train.last.station) continue
      if (candidate.start < train.end + minTurn) continue
      if (!best || candidate.start < best.start || (candidate.start === best.start && candidate.dir !== train.dir && best.dir === train.dir)) best = candidate
    }
    if (best) {
      next.set(train.key, best)
      hasPrev.add(best.key)
    }
  }
  const heads = trains.filter(train => !hasPrev.has(train.key)).sort((a, b) => a.start - b.start)
  return heads.map((head, index) => {
    const items = []
    let current = head
    const guard = new Set()
    while (current && !guard.has(current.key)) {
      guard.add(current.key)
      items.push({ t: "r", key: current.key })
      current = next.get(current.key)
    }
    return { id: newOpId(), no: padNo(index, heads.length), items }
  })
}

// 列車が運用のどこにあるか
export function locateTrains(ops) {
  const map = new Map()
  ;(ops || []).forEach((op, opIndex) => {
    op.items.forEach((item, itemIndex) => {
      if (item.t === "r") map.set(item.key, { op, opIndex, itemIndex })
    })
  })
  return map
}

export function hasStabling(station) {
  return (station?.tracks || []).some(track => track.kind === TRACK_KIND.stabling)
}

/**
 * 入換を挟まずに同じ駅で折り返す組（番線の自動割り当てで同じ線にまとめる）
 */
export function turnPairs(model, dia, ops) {
  const pairs = []
  for (const op of ops || []) {
    for (let i = 0; i < op.items.length - 1; i++) {
      const a = op.items[i]
      const b = op.items[i + 1]
      if (a.t !== "r" || b.t !== "r") continue
      const ta = findTrain(model, dia, a.key)
      const tb = findTrain(model, dia, b.key)
      if (!ta || !tb || ta.last.station !== tb.first.station) continue
      pairs.push([ta, tb])
    }
  }
  return pairs
}

/**
 * 入換なしで1日が始まる・終わる運用の列車（夜のあいだホームにいる）
 */
export function nightTrains(ops) {
  const start = []
  const end = []
  for (const op of ops || []) {
    const first = op.items[0]
    const last = op.items[op.items.length - 1]
    if (first?.t === "r") start.push(first.key)
    if (last?.t === "r") end.push(last.key)
  }
  return { start, end }
}

// ---- 留置線の空き ----

function makeStableBook(stations) {
  const book = new Map() // "station|track" -> [start, end][]
  return {
    add(station, track, start, end) {
      if (track === null || track === undefined) return
      // 入換の前後（30 秒）も線をふさぐので、少し広めに取る
      start -= 30
      end += 30
      const key = `${station}|${track}`
      if (!book.has(key)) book.set(key, [])
      book.get(key).push([start, end])
    },
    fits(station, track, start, end) {
      const capacity = Math.max(1, Number(stations[station]?.tracks?.[track]?.capacity) || 1)
      const list = (book.get(`${station}|${track}`) || []).filter(([s, e]) => s < end && start < e)
      // 区間の中でいちばん多く重なる数
      const events = []
      for (const [s, e] of list) events.push([Math.max(s, start), 1], [Math.min(e, end), -1])
      events.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      let current = 0
      let peak = 0
      for (const [, delta] of events) { current += delta; peak = Math.max(peak, current) }
      return peak < capacity
    },
  }
}

function stablingTracks(station) {
  return (station?.tracks || []).map((track, index) => ({ track, index })).filter(item => item.track.kind === TRACK_KIND.stabling).map(item => item.index)
}

function pickStabling(book, stations, station, start, end) {
  const list = stablingTracks(stations[station])
  if (!list.length) return null
  // 空いている留置線がなければ null（ホームに置いたままにする）
  return list.find(index => book.fits(station, index, start, end)) ?? null
}

// 運用に入っている入換を、留置線の空きとして記録する
function bookExisting(book, op) {
  let since = null
  let where = null
  op.items.forEach((item, index) => {
    if (item.t !== "x") { since = null; where = null; return }
    const isFirst = index === 0
    if (isFirst && item.from !== undefined && item.dep !== null) book.add(item.station, item.from, DAY_START, item.dep)
    if (where && since !== null && item.dep !== null) book.add(where.station, where.track, since, item.dep)
    where = { station: item.station, track: item.to }
    since = item.arr
  })
  const last = op.items[op.items.length - 1]
  if (last?.t === "x" && last.arr !== null) book.add(last.station, last.to, last.arr, DAY_END)
}

/**
 * 運用の入換を作り直す（列車だけを残して、出区・入区・留置・番線の移動を足す）。
 * @param ops ダイヤの運用（全部）
 * @param targetIds 作り直す運用の id（省略で全部）
 */
export function rebuildShunts({ model, dia, ops, stations, assign, targetIds = null }) {
  const targets = targetIds ? new Set(targetIds) : null
  const book = makeStableBook(stations)
  for (const op of ops) if (targets && !targets.has(op.id)) bookExisting(book, op)

  const trackOf = (key, station) => assign?.[key]?.[station]
  const order = [...ops].sort((a, b) => firstTime(model, dia, a) - firstTime(model, dia, b))
  const rebuilt = new Map()
  for (const op of order) {
    if (targets && !targets.has(op.id)) continue
    const trains = opTrains(op).map(key => findTrain(model, dia, key)).filter(Boolean)
    const items = []
    trains.forEach((train, index) => {
      const station = train.first.station
      if (index === 0) {
        // 出区（留置線のある駅から始まるとき）
        const depTrack = trackOf(train.key, station)
        if (hasStabling(stations[station])) {
          const arr = train.start - SHUNT_GAP - 2 * 60
          const dep = arr - SHUNT_RUN
          const from = pickStabling(book, stations, station, DAY_START, dep)
          if (from !== null) {
            book.add(station, from, DAY_START, dep)
            items.push({ t: "x", station, dep, arr, from, to: depTrack ?? null, num: "" })
          }
        }
      } else {
        const prev = trains[index - 1]
        const at = prev.last.station
        const gap = train.start - prev.end
        const fromTrack = trackOf(prev.key, at)
        const toTrack = trackOf(train.key, train.first.station)
        const inDep = prev.end + SHUNT_GAP
        const inArr = inDep + SHUNT_RUN
        const outArr = train.start - SHUNT_GAP - 2 * 60
        const outDep = outArr - SHUNT_RUN
        const stable = at === train.first.station && gap >= STABLE_MIN && hasStabling(stations[at])
          ? pickStabling(book, stations, at, inArr, outDep)
          : null
        if (stable !== null) {
          book.add(at, stable, inArr, outDep)
          items.push({ t: "x", station: at, dep: inDep, arr: inArr, from: fromTrack ?? null, to: stable, num: "" })
          items.push({ t: "x", station: at, dep: outDep, arr: outArr, from: stable, to: toTrack ?? null, num: "" })
        } else if (at === train.first.station && fromTrack !== undefined && toTrack !== undefined && fromTrack !== toTrack) {
          // 着いた線と出る線が違う → 番線の移動
          const room = Math.max(0, gap - 2 * 60)
          const dep = prev.end + Math.min(SHUNT_GAP, Math.floor(room / 2))
          const arr = Math.min(dep + SHUNT_RUN, train.start - 60)
          items.push({ t: "x", station: at, dep, arr: Math.max(arr, dep), from: fromTrack, to: toTrack, num: "" })
        }
      }
      items.push({ t: "r", key: train.key })
      if (index === trains.length - 1) {
        // 入区
        const station2 = train.last.station
        const dep = train.end + SHUNT_GAP
        const arr = dep + SHUNT_RUN
        const to = hasStabling(stations[station2]) ? pickStabling(book, stations, station2, arr, DAY_END) : null
        if (to !== null) {
          book.add(station2, to, arr, DAY_END)
          items.push({ t: "x", station: station2, dep, arr, from: trackOf(train.key, station2) ?? null, to, num: "" })
        }
      }
    })
    // 回送番号などの手入力は、同じ駅・同じ向き（出区／入区）の入換に引き継ぐ
    const oldShunts = op.items.filter(item => item.t === "x" && item.num)
    for (const item of items) {
      if (item.t !== "x") continue
      const same = oldShunts.find(old => old.station === item.station && Math.abs((old.dep ?? 0) - (item.dep ?? 0)) < 30 * 60)
      if (same) item.num = same.num
    }
    rebuilt.set(op.id, { ...op, items })
  }
  return ops.map(op => rebuilt.get(op.id) || op)
}

function firstTime(model, dia, op) {
  const key = opTrains(op)[0]
  return findTrain(model, dia, key)?.start ?? 0
}

export function sortOps(model, dia, ops) {
  return [...ops].sort((a, b) => firstTime(model, dia, a) - firstTime(model, dia, b))
}

// ---- 線のふさがり ----

/**
 * 駅・番線ごとに、線をふさいでいる区間を作る。
 * @returns { occ: [{ station, track, start, end, kind, owner, label, keys }], issues: [...] }
 *   kind: stop / pass / turn / prep / stable / night / shunt
 *   owner: 運用の id（運用に入っていない列車は "t:列車key"）
 */
export function buildOccupancy({ model, dia, ops, stations, assign }) {
  const occ = []
  const issues = []
  const trackOf = (key, station) => assign?.[key]?.[station]
  const push = (station, track, start, end, kind, owner, label, keys = []) => {
    if (track === undefined || track === null || start === null || end === null) return
    occ.push({ station, track, start, end: Math.max(end, start), kind, owner, label, keys })
  }
  const located = locateTrains(ops)

  const trainStops = (train, owner) => {
    for (const point of train.points) {
      if (point.isStart || point.isEnd) continue
      const track = trackOf(train.key, point.station)
      if (point.isPass) {
        if (point.arr !== null) push(point.station, track, point.arr - PASS_HALF, point.arr + PASS_HALF, "pass", owner, train.label, [train.key])
        continue
      }
      const arr = point.arr ?? point.dep
      const dep = point.dep ?? point.arr
      if (arr === null) continue
      push(point.station, track, arr, Math.max(dep, arr + MIN_DWELL), "stop", owner, train.label, [train.key])
    }
  }

  for (const op of ops || []) {
    let pos = null // { station, track, since, keys, label }
    const opLabel = `運用 ${op.no}`
    op.items.forEach((item, index) => {
      if (item.t === "r") {
        const train = findTrain(model, dia, item.key)
        if (!train) {
          issues.push({ kind: "missing", op: op.id, message: `${opLabel}: 列車 ${item.key} がダイヤにありません` })
          return
        }
        const s0 = train.first.station
        const t0 = trackOf(train.key, s0)
        if (pos) {
          if (pos.station !== s0) {
            issues.push({ kind: "gap", op: op.id, message: `${opLabel}: ${pos.label} のあと ${stations[pos.station]?.name} から ${stations[s0]?.name} へ、つながっていません（${train.label}）` })
            push(pos.station, pos.track, pos.since, pos.since + PREP, "prep", op.id, pos.label, pos.keys)
            push(s0, t0, train.start - PREP, train.start, "prep", op.id, train.label, [train.key])
          } else {
            if (pos.track !== undefined && pos.track !== null && t0 !== undefined && pos.track !== t0) {
              issues.push({ kind: "track", op: op.id, station: s0, message: `${opLabel}: ${stations[s0]?.name}で ${pos.label} の着いた線と ${train.label} の出る線が違うのに、入換がありません` })
            }
            if (train.start < pos.since) {
              issues.push({ kind: "time", op: op.id, message: `${opLabel}: ${train.label} の発車（${clock(train.start, true)}）が前の動き（${clock(pos.since, true)}）より前です` })
            }
            const kind = pos.stabling ? "stable" : "turn"
            push(s0, pos.track, pos.since, train.start, kind, op.id, `${pos.label} → ${train.label}`, [...pos.keys, train.key])
            if (pos.track !== t0) push(s0, t0, train.start - PREP, train.start, "prep", op.id, train.label, [train.key])
          }
        } else {
          // 運用の最初が列車 → その前の夜からホームにいる
          push(s0, t0, DAY_START, train.start, index === 0 ? "night" : "prep", op.id, `${train.label}（前日から）`, [train.key])
          if (hasStabling(stations[s0])) {
            issues.push({ kind: "no-shunt", op: op.id, station: s0, message: `${opLabel}: ${stations[s0]?.name}で出区の入換がなく、前日から ${train.label} の発車までホームにいます（留置線が空いていなければ、配線で足してください）` })
          }
        }
        trainStops(train, op.id)
        pos = { station: train.last.station, track: trackOf(train.key, train.last.station), since: train.end, keys: [train.key], label: train.label, stabling: false }
        return
      }
      // 入換
      const name = stations[item.station]?.name || ""
      const label = `入換 ${name}${item.num ? `（${item.num}）` : ""}`
      if (item.dep === null || item.dep === undefined || item.arr === null || item.arr === undefined) {
        issues.push({ kind: "shunt-time", op: op.id, message: `${opLabel}: ${name}の入換の時刻が決まっていません` })
      }
      if (item.from === null || item.from === undefined || item.to === null || item.to === undefined) {
        issues.push({ kind: "shunt-track", op: op.id, message: `${opLabel}: ${name}の入換の番線が決まっていません` })
      }
      const dep = item.dep ?? pos?.since ?? DAY_START
      const arr = item.arr ?? dep
      if (pos) {
        if (pos.station !== item.station) {
          issues.push({ kind: "gap", op: op.id, message: `${opLabel}: ${stations[pos.station]?.name}にいる編成が ${name}で入換になっています` })
        } else if (pos.track !== undefined && pos.track !== null && item.from !== null && item.from !== undefined && pos.track !== item.from) {
          issues.push({ kind: "track", op: op.id, station: item.station, message: `${opLabel}: ${name}の入換の出る線が、編成のいる線と違います` })
        }
        if (dep < pos.since) issues.push({ kind: "time", op: op.id, message: `${opLabel}: ${name}の入換（${clock(dep, true)}）が前の動き（${clock(pos.since, true)}）より前です` })
        push(item.station, item.from ?? pos.track, pos.since, dep, pos.stabling ? "stable" : "turn", op.id, pos.label, pos.keys)
      } else {
        // 出区: その前の夜から留置線にいる
        push(item.station, item.from, DAY_START, dep, "night", op.id, `運用 ${op.no}（前日から）`)
      }
      if (arr < dep) issues.push({ kind: "time", op: op.id, message: `${opLabel}: ${name}の入換の着が発より前です` })
      push(item.station, item.from, dep, dep + 30, "shunt", op.id, label)
      push(item.station, item.to, arr - 30, arr, "shunt", op.id, label)
      const toTrack = stations[item.station]?.tracks?.[item.to]
      pos = { station: item.station, track: item.to, since: arr, keys: [], label, stabling: toTrack?.kind === TRACK_KIND.stabling }
    })
    if (pos) {
      push(pos.station, pos.track, pos.since, DAY_END, "night", op.id, `${pos.label}（翌日まで）`, pos.keys)
      const lastItem = op.items[op.items.length - 1]
      if (lastItem?.t === "r" && hasStabling(stations[pos.station])) {
        issues.push({ kind: "no-shunt", op: op.id, station: pos.station, message: `${opLabel}: ${stations[pos.station]?.name}で入区の入換がなく、${pos.label} が翌日までホームにいます（留置線が空いていなければ、配線で足してください）` })
      }
    }
  }

  // 運用に入っていない列車
  for (const train of trainsOf(model, dia)) {
    if (located.has(train.key)) continue
    const owner = `t:${train.key}`
    push(train.first.station, trackOf(train.key, train.first.station), train.start - PREP, train.start, "prep", owner, train.label, [train.key])
    trainStops(train, owner)
    push(train.last.station, trackOf(train.key, train.last.station), train.end, train.end + PREP, "prep", owner, train.label, [train.key])
  }
  return { occ, issues }
}

/**
 * 重なり（ホーム）と容量オーバー（留置線）を探す。
 */
export function findConflicts(occ, stations) {
  const groups = new Map()
  for (const item of occ) {
    const key = `${item.station}|${item.track}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  const conflicts = []
  groups.forEach((list, key) => {
    const [station, track] = key.split("|").map(Number)
    const info = stations[station]?.tracks?.[track]
    const capacity = info?.kind === TRACK_KIND.stabling ? Math.max(1, Number(info.capacity) || 1) : 1
    list.sort((a, b) => a.start - b.start)
    // 区間ごとに、同時にいる持ち主（運用）の数を数える
    const events = []
    for (const item of list) {
      if (item.end <= item.start) continue
      events.push({ time: item.start, delta: 1, item }, { time: item.end, delta: -1, item })
    }
    events.sort((a, b) => a.time - b.time || a.delta - b.delta)
    const active = new Map() // owner -> count
    let open = null
    for (const event of events) {
      const owner = event.item.owner
      if (event.delta > 0) active.set(owner, (active.get(owner) || 0) + 1)
      else {
        const left = (active.get(owner) || 1) - 1
        if (left <= 0) active.delete(owner)
        else active.set(owner, left)
      }
      const over = active.size > capacity
      if (over && !open) {
        open = { station, track, start: event.time, owners: new Set(active.keys()), kind: capacity > 1 || info?.kind === TRACK_KIND.stabling ? "capacity" : "overlap" }
      } else if (over && open) {
        active.forEach((_, ownerKey) => open.owners.add(ownerKey))
      } else if (!over && open) {
        open.end = event.time
        if (open.end > open.start) conflicts.push(open)
        open = null
      }
    }
  })
  return conflicts.map(conflict => {
    const items = occ.filter(item => item.station === conflict.station && item.track === conflict.track
      && conflict.owners.has(item.owner) && item.start < conflict.end && conflict.start < item.end)
    return { ...conflict, owners: [...conflict.owners], items }
  })
}

/**
 * 向きの合わない線に入っている列車（強い警告ではない）
 */
export function directionWarnings({ model, dia, stations, assign }) {
  const list = []
  for (const train of trainsOf(model, dia)) {
    for (const point of train.points) {
      if (point.isStart || point.isEnd) continue
      const index = assign?.[train.key]?.[point.station]
      if (index === undefined) continue
      const track = stations[point.station]?.tracks?.[index]
      if (!track) list.push({ key: train.key, station: point.station, kind: "nottrack" })
      else if (!isPlatform(track)) list.push({ key: train.key, station: point.station, kind: "stabling" })
      else if (!dirFits(track, train.dir)) list.push({ key: train.key, station: point.station, kind: "dir" })
    }
  }
  return list
}

// ---- 運用の編集 ----

/**
 * 入換の「列車の側」の番線を、列車の番線に合わせる（出区の入る線・入区の出る線）。
 */
export function syncShuntTracks({ model, dia, ops, assign }) {
  return (ops || []).map(op => {
    let changed = false
    const items = op.items.map((item, index) => {
      if (item.t !== "x") return item
      const prev = op.items[index - 1]
      const next = op.items[index + 1]
      let { from, to } = item
      if (prev?.t === "r") {
        const train = findTrain(model, dia, prev.key)
        if (train && train.last.station === item.station) {
          const value = assign?.[prev.key]?.[item.station]
          if (value !== undefined) from = value
        }
      }
      if (next?.t === "r") {
        const train = findTrain(model, dia, next.key)
        if (train && train.first.station === item.station) {
          const value = assign?.[next.key]?.[item.station]
          if (value !== undefined) to = value
        }
      }
      if (from === item.from && to === item.to) return item
      changed = true
      return { ...item, from, to }
    })
    return changed ? { ...op, items } : op
  })
}

// 入換の向き（出区・入区・番線の移動）
export function shuntKind(item, stations) {
  const tracks = stations[item.station]?.tracks || []
  const fromStable = tracks[item.from]?.kind === TRACK_KIND.stabling
  const toStable = tracks[item.to]?.kind === TRACK_KIND.stabling
  if (fromStable && !toStable) return "出区"
  if (!fromStable && toStable) return "入区"
  if (fromStable && toStable) return "留置線の移動"
  return "番線の移動"
}

/** 列車の後ろで運用を分ける。分けた後ろの運用の id を返す */
export function splitAfter(ops, opId, itemIndex) {
  const index = ops.findIndex(op => op.id === opId)
  if (index === -1) return { ops, ids: [] }
  const op = ops[index]
  const head = op.items.slice(0, itemIndex + 1)
  const tail = op.items.slice(itemIndex + 1)
  if (!tail.some(item => item.t === "r") || !head.some(item => item.t === "r")) return { ops, ids: [] }
  const created = { id: newOpId(), no: `${op.no}-2`, items: tail }
  const next = [...ops]
  next.splice(index, 1, { ...op, items: head }, created)
  return { ops: next, ids: [op.id, created.id] }
}

/** 列車を運用から外す（前後があれば2つの運用に分ける） */
export function removeTrain(ops, opId, key) {
  const index = ops.findIndex(op => op.id === opId)
  if (index === -1) return { ops, ids: [] }
  const op = ops[index]
  const at = op.items.findIndex(item => item.t === "r" && item.key === key)
  if (at === -1) return { ops, ids: [] }
  const before = op.items.slice(0, at)
  const after = op.items.slice(at + 1)
  const parts = []
  if (before.some(item => item.t === "r")) parts.push({ ...op, items: before })
  if (after.some(item => item.t === "r")) parts.push({ id: newOpId(), no: parts.length ? `${op.no}-2` : op.no, items: after })
  const next = [...ops]
  next.splice(index, 1, ...parts)
  return { ops: next, ids: parts.map(part => part.id) }
}

/** 運用 B（または運用に入っていない列車）を運用 A の後ろにつなぐ */
export function appendTo(ops, opId, { opId: otherId = null, key = null }) {
  const index = ops.findIndex(op => op.id === opId)
  if (index === -1) return { ops, ids: [] }
  const op = ops[index]
  let addition = []
  let next = ops
  if (otherId) {
    const other = ops.find(item => item.id === otherId)
    if (!other) return { ops, ids: [] }
    addition = other.items
    next = ops.filter(item => item.id !== otherId)
  } else if (key) {
    addition = [{ t: "r", key }]
  }
  next = next.map(item => (item.id === opId ? { ...op, items: [...op.items, ...addition] } : item))
  return { ops: next, ids: [opId] }
}

/** 運番を始発の早い順に振り直す */
export function renumber(model, dia, ops) {
  const sorted = sortOps(model, dia, ops)
  return sorted.map((op, index) => ({ ...op, no: padNo(index, sorted.length) }))
}

/**
 * 運用の後ろにつなげる候補（終着駅から、終着より後に出る運用の先頭・運用に入っていない列車）
 */
export function appendCandidates({ model, dia, ops, opId }) {
  const op = ops.find(item => item.id === opId)
  if (!op) return []
  const keys = opTrains(op)
  const last = findTrain(model, dia, keys[keys.length - 1])
  if (!last) return []
  const located = locateTrains(ops)
  const list = []
  for (const other of ops) {
    if (other.id === opId) continue
    const head = findTrain(model, dia, opTrains(other)[0])
    if (head && head.first.station === last.last.station && head.start >= last.end) {
      list.push({ opId: other.id, label: `運用 ${other.no}（${head.label} ${clock(head.start)}発〜）`, time: head.start })
    }
  }
  for (const train of trainsOf(model, dia)) {
    if (located.has(train.key)) continue
    if (train.first.station === last.last.station && train.start >= last.end) {
      list.push({ key: train.key, label: `${train.label} ${clock(train.start)}発（運用なし）`, time: train.start })
    }
  }
  return list.sort((a, b) => a.time - b.time)
}
