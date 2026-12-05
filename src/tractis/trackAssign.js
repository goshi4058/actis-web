// TrACTIS: 番線の自動割り当て
//
// 駅ごとに、列車が線をふさぐ区間（停車・通過・折返し）を時刻順に並べ、空いている線に入れていく。
// - 通過は主本線、待避する列車（止まっている間に後続が通過・先発する）は副本線を優先
// - 同じ駅で折り返す（運用で続いていて入換を挟まない）2本は同じ線にまとめる
// - 留置線には列車を入れない（入換で出入りする）
// - 入りきらないときも割り当て、重なりは「確認が必要なところ」に出す
// 手で直したところ（manual）は動かさない。

import { TRACK_KIND, TRACK_DIR, DAY, DAY_START } from "./trackProposal.js"
import { trainsOf } from "./trainModel.js"

const PASS_HALF = 15
const MIN_DWELL = 30
// 始発の前・終着の後に線をふさぐ時間（出区・入区の入換に合わせて少し長め）
const HOLD_BEFORE = 5 * 60 + 30
const HOLD_AFTER = 3 * 60 + 30

export function isPlatform(track) {
  return track && track.kind !== TRACK_KIND.stabling
}

export function dirFits(track, dir) {
  if (!track) return false
  return track.dir === TRACK_DIR.both || track.dir === dir
}

// 主本線（メモに「主本線」とあればそれ、なければ下りは最初の下り線・上りは最後の上り線）
export function mainTrack(tracks, dir) {
  const platforms = tracks.map((track, index) => ({ track, index })).filter(item => isPlatform(item.track))
  const noted = platforms.find(item => item.track.dir === dir && /主本線/.test(item.track.note || ""))
  if (noted) return noted.index
  const same = platforms.filter(item => item.track.dir === dir)
  if (same.length) return dir === 0 ? same[0].index : same[same.length - 1].index
  return null
}

function candidateOrder(tracks, dirs, preference) {
  const platforms = tracks.map((track, index) => ({ track, index })).filter(item => isPlatform(item.track))
  if (dirs.length > 1) {
    // 折返し: 上下兼用 → 着いた向き → 出る向き → そのほか
    const both = platforms.filter(item => item.track.dir === TRACK_DIR.both)
    const arrive = platforms.filter(item => item.track.dir === dirs[0])
    const leave = platforms.filter(item => item.track.dir === dirs[1])
    const rest = platforms.filter(item => !both.includes(item) && !arrive.includes(item) && !leave.includes(item))
    return [...both, ...arrive, ...leave, ...rest].map(item => item.index)
  }
  const dir = dirs[0]
  const main = mainTrack(tracks, dir)
  const fitting = platforms.filter(item => dirFits(item.track, dir)).map(item => item.index)
  const others = platforms.filter(item => !dirFits(item.track, dir)).map(item => item.index)
  let ordered = fitting
  if (main !== null) {
    const rest = fitting.filter(index => index !== main)
    ordered = preference === "side" ? [...rest, main] : [main, ...rest]
  }
  return [...ordered, ...others]
}

/**
 * 線をふさぐ単位（ユニット）を作る。
 * pairs: 同じ線にまとめる [前の列車, 次の列車]（同じ駅で入換なしに折り返すもの）
 */
function buildUnits(trains, pairs, night = {}) {
  const nightStart = new Set(night.start || [])
  const nightEnd = new Set(night.end || [])
  const units = new Map() // station -> unit[]
  const add = (station, unit) => {
    if (!units.has(station)) units.set(station, [])
    units.get(station).push(unit)
  }
  const pairedEnd = new Map()
  const pairedStart = new Map()
  for (const [a, b] of pairs) {
    pairedEnd.set(a.key, b)
    pairedStart.set(b.key, a)
  }
  for (const train of trains) {
    for (const point of train.points) {
      if (point.isStart) {
        if (pairedStart.has(train.key)) continue
        const dep = point.dep ?? 0
        add(point.station, { members: [[train.key, point.station]], start: nightStart.has(train.key) ? DAY_START : dep - HOLD_BEFORE, end: dep, dirs: [train.dir], pass: false, train })
        continue
      }
      if (point.isEnd) {
        const next = pairedEnd.get(train.key)
        const arr = point.arr ?? 0
        if (next) {
          add(point.station, {
            members: [[train.key, point.station], [next.key, point.station]],
            start: arr,
            end: Math.max(next.start, arr + MIN_DWELL),
            dirs: next.dir === train.dir ? [train.dir] : [train.dir, next.dir],
            pass: false,
            train,
          })
        } else {
          add(point.station, { members: [[train.key, point.station]], start: arr, end: nightEnd.has(train.key) ? DAY_START + DAY : arr + HOLD_AFTER, dirs: [train.dir], pass: false, train })
        }
        continue
      }
      if (point.isPass) {
        if (point.arr === null) continue
        add(point.station, { members: [[train.key, point.station]], start: point.arr - PASS_HALF, end: point.arr + PASS_HALF, dirs: [train.dir], pass: true, train })
        continue
      }
      const arr = point.arr ?? point.dep
      const dep = point.dep ?? point.arr
      if (arr === null || dep === null) continue
      add(point.station, { members: [[train.key, point.station]], start: arr, end: Math.max(dep, arr + MIN_DWELL), dirs: [train.dir], pass: false, train })
    }
  }
  return units
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end
}

/**
 * 自動で割り当てる。
 * @param model 秒の調整を当てはめたモデル
 * @param stations 駅の配線（[{ index, tracks }]）
 * @param pairs 同じ線にまとめる折返し
 * @param night 夜のあいだホームに止めておく列車 { start: [その日の最初の列車], end: [最後の列車] }
 * @param current いまの割り当て { [trainKey]: { [station]: 番線 } }
 * @param manual 手で決めたところ { "trainKey|station": true }（これは動かさない）
 * @returns 新しい割り当て
 */
export function autoAssign({ model, dia, stations, pairs = [], night = {}, current = {}, manual = {} }) {
  const trains = trainsOf(model, dia)
  const units = buildUnits(trains, pairs, night)
  const result = {}
  const put = (key, station, track) => {
    if (!result[key]) result[key] = {}
    result[key][station] = track
  }

  units.forEach((list, station) => {
    const tracks = stations[station]?.tracks || []
    if (!tracks.some(isPlatform)) return
    list.sort((a, b) => a.start - b.start || Number(a.pass) - Number(b.pass))
    // 待避（止まっている間に同じ向きの列車が通過・先発する）を先に調べる
    for (const unit of list) {
      if (unit.pass || unit.dirs.length > 1 || unit.end - unit.start < 60) continue
      unit.overtaken = list.some(other => other !== unit && other.dirs.length === 1 && other.dirs[0] === unit.dirs[0]
        && other.start > unit.start && other.end < unit.end + 1 && (other.pass || other.start >= unit.start + 30))
    }
    const placed = tracks.map(() => [])
    // 手で決めた分を先に置く
    const free = []
    for (const unit of list) {
      const fixed = unit.members.map(([key, st]) => (manual[`${key}|${st}`] ? current[key]?.[st] : undefined)).find(value => value !== undefined)
      if (fixed !== undefined && tracks[fixed]) {
        unit.track = fixed
        placed[fixed].push(unit)
      } else {
        free.push(unit)
      }
    }
    for (const unit of free) {
      const order = candidateOrder(tracks, unit.dirs, unit.pass ? "main" : unit.overtaken ? "side" : "main")
      let chosen = order.find(index => !placed[index].some(other => overlaps(other, unit)))
      if (chosen === undefined) chosen = order[0]
      if (chosen === undefined) continue
      unit.track = chosen
      placed[chosen].push(unit)
    }
    for (const unit of list) {
      if (unit.track === undefined) continue
      for (const [key, st] of unit.members) put(key, st, unit.track)
    }
  })
  return result
}

export function countAssigned(model, dia, assign) {
  let done = 0
  let total = 0
  for (const train of trainsOf(model, dia)) {
    for (const point of train.points) {
      total++
      if (assign?.[train.key]?.[point.station] !== undefined) done++
    }
  }
  return { done, total }
}
