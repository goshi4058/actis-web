// 運転会の当日の状態（列車がどこを走っているか・遅れ・乗務員が今どの列車か）。画面にも Firebase にも依存しない。
// 列車の位置は、ダイヤと遅れの報告からの推定。時刻はすべてダイヤ時刻の秒（4:00 始まり）
import { analyzeRoster } from "../utils/rosterCalc.js"
import { trainNoKey } from "../utils/trainId.js"
import { DAY_LENGTH } from "../utils/diagramCalc.js"
import { alignToWindow, daySec } from "./eventClock.js"

// 遅れ・運休を保存するキー
export const trainKeyOf = train => `${train?.direction || "Kudari"}_${trainNoKey(train?.trainNo)}`

const isPass = row => row?.isPass === true || String(row?.stopType ?? "1") === "2"
const normalize = value => String(value ?? "").replace(/\s/g, "")
export const typeOf = train => train?.type || train?.typeShort || "普通"
export const destinationOf = train => train?.destination || train?.finalDest || train?.stations?.at(-1)?.name || ""

/** 駅ごとの着・発（時刻のない行は除く）。index は train.stations の中の位置 */
export function timelineOf(train, window = null) {
  const result = []
  let prev = null
  for (const [index, row] of (Array.isArray(train?.stations) ? train.stations : []).entries()) {
    const read = value => {
      let sec = daySec(value)
      if (sec < 0) return null
      if (prev === null && window) sec = alignToWindow(sec, window)
      while (prev !== null && sec < prev - DAY_LENGTH / 2) sec += DAY_LENGTH
      prev = prev === null ? sec : Math.max(prev, sec)
      return sec
    }
    const arr = read(row?.arrival), dep = read(row?.departure || row?.single)
    if (arr === null && dep === null) continue
    const last = result[result.length - 1]
    const item = { index, name: row.name, track: row.track || row.trackName || "", pass: isPass(row), arr: arr ?? dep, dep: dep ?? arr }
    // 分岐駅は着と発が別の行になっていることがあるので、1駅にまとめる
    if (last && normalize(last.name) === normalize(item.name)) Object.assign(last, { dep: item.dep, track: last.track || item.track, pass: last.pass && item.pass })
    else result.push(item)
  }
  return result
}

/**
 * 今の列車の様子（delay は秒）。
 *   phase: "before" 始発駅で発車前 ／ "stop" 駅に停車中 ／ "run" 駅間 ／ "done" 終着
 *   next: 次に着く・発車する停車駅の timeline の中の番号（通過駅は飛ばす）、leaving: その駅の発車待ち
 *   at・to: 位置（駅と駅の間なら at〜to、progress は 0〜1）
 */
export function positionAt(timeline, sec, delay = 0) {
  if (!timeline.length) return { phase: "done", next: -1, leaving: false, at: null, to: null, progress: 0 }
  const now = sec - delay, end = timeline.length - 1
  const nextStop = from => {
    for (let i = from; i <= end; i++) if (!timeline[i].pass) return i
    return end
  }
  if (now < timeline[0].dep) return { phase: "before", next: 0, leaving: true, at: 0, to: null, progress: 0 }
  if (now >= timeline[end].arr) return { phase: "done", next: -1, leaving: false, at: end, to: null, progress: 0 }
  for (let i = 0; i < end; i++) {
    if (i > 0 && now >= timeline[i].arr && now < timeline[i].dep) {
      return { phase: "stop", next: i, leaving: true, at: i, to: null, progress: 0 }
    }
    if (now >= timeline[i].dep && now < timeline[i + 1].arr) {
      const span = timeline[i + 1].arr - timeline[i].dep
      return { phase: "run", next: nextStop(i + 1), leaving: false, at: i, to: i + 1, progress: span > 0 ? (now - timeline[i].dep) / span : 0 }
    }
  }
  return { phase: "stop", next: end, leaving: false, at: end, to: null, progress: 0 }
}

/**
 * 遅れと到着・出発の報告を合わせた位置。state は delaysOf の値。
 * 報告した駅より手前にいる計算になるときは、報告した駅（出発なら、出てすぐ）に合わせる
 */
export function positionOf(timeline, sec, state) {
  const position = positionAt(timeline, sec, state?.sec || 0)
  const mark = state?.mark
  // 時計を報告より前に戻したときは使わない
  if (!mark || sec < mark.diaSec - 1) return position
  const at = timeline.findIndex(stop => stop.index === mark.stop)
  if (at < 0 || position.phase === "done") return position
  const end = timeline.length - 1
  const here = position.phase === "before" ? -1 : position.at
  if (mark.kind === "arr" && here < at) {
    return at === end
      ? { phase: "done", next: -1, leaving: false, at, to: null, progress: 0 }
      : { phase: "stop", next: at, leaving: true, at, to: null, progress: 0 }
  }
  if (mark.kind === "dep" && at < end && (here < at || (here === at && position.to === null))) {
    const next = timeline.findIndex((stop, i) => i > at && (!stop.pass || i === end))
    return { phase: "run", next, leaving: false, at, to: at + 1, progress: 0.05 }
  }
  return position
}

// 到着が遅れたとき、停車時間を最低これだけは取る（ダイヤの停車時間が短ければ、その時間）
const DWELL_SECONDS = 20

/** 到着・出発を押した時刻から、その先の遅れ（秒、0以上） */
export function delayFromMark(stop, kind, sec) {
  return kind === "arr" && stop.dep > stop.arr
    ? Math.max(0, sec + Math.min(DWELL_SECONDS, stop.dep - stop.arr) - stop.dep)
    : Math.max(0, sec - (kind === "arr" ? stop.arr : stop.dep))
}

/** 今、報告できるもの（走行中は前の駅の出発と次の駅の到着、停車中はその駅の到着と出発） */
export function markChoices(timeline, position) {
  if (!timeline.length || position.at === null || position.phase === "done") return []
  const end = timeline.length - 1
  if (position.phase === "run") {
    let from = position.at
    while (from > 0 && timeline[from].pass) from--
    return [{ index: from, kind: "dep" }, { index: position.next, kind: "arr" }]
  }
  return [{ index: position.at, kind: "arr" }, { index: position.at, kind: "dep" }]
    .filter(item => (item.kind === "arr" ? item.index > 0 : item.index < end))
}

/** 場所の言葉（中町〜織本 / 織本） */
export function placeOf(timeline, position) {
  if (position.at === null || !timeline[position.at]) return ""
  return position.to === null ? timeline[position.at].name : `${timeline[position.at].name}〜${timeline[position.to].name}`
}

// 折返しに最低限かかる時間。ダイヤの折返しがこれより短ければ、ダイヤの時間で折り返せるとみなす
const TURN_SECONDS = 60

/**
 * 列車ごとの遅れ。報告のある列車はその値、ない列車は同じ運用の前の列車から受ける遅れ（見込み）。
 * reported: { 列車のキー: { sec } }、changes: { 列車のキー: { cancelled } }
 * marks: { 列車のキー: 最後の到着・出発の報告 { stop（train.stations の番号）, kind, diaSec } }
 * 戻り値: Map(キー → { sec, reported, cancelled, mark? })
 */
export function delaysOf(trains, reported = {}, changes = {}, window = null, marks = {}) {
  const result = new Map()
  const chains = new Map()
  for (const train of trains) {
    const line = timelineOf(train, window)
    const key = trainKeyOf(train)
    if (!line.length) continue
    const item = { key, train, line }
    const unit = String(train.unyo || "").trim() || key
    if (!chains.has(unit)) chains.set(unit, [])
    chains.get(unit).push(item)
  }
  for (const chain of chains.values()) {
    chain.sort((a, b) => a.line[0].dep - b.line[0].dep)
    let prev = null
    for (const item of chain) {
      const own = reported?.[item.key]
      const cancelled = changes?.[item.key]?.cancelled === true
      let sec = 0
      if (own) sec = Number(own.sec) || 0
      else if (prev && normalize(prev.line.at(-1).name) === normalize(item.line[0].name)) {
        const gap = item.line[0].dep - prev.line.at(-1).arr
        if (gap >= 0) sec = Math.max(0, prev.line.at(-1).arr + prev.sec + Math.min(TURN_SECONDS, gap) - item.line[0].dep)
      }
      const mark = marks?.[item.key]
      result.set(item.key, { sec, reported: Boolean(own), cancelled, ...(mark ? { mark } : {}) })
      // 運休の列車は走らないので、その先へは遅れを伝えない
      prev = cancelled ? null : { ...item, sec }
    }
  }
  return result
}

// 遅れの分。秒は切り捨て（1分に満たない遅れは定時と言う）
export const delayMinutes = sec => Math.floor((Number(sec) || 0) / 60)
export const delayText = sec => (delayMinutes(sec) > 0 ? `${delayMinutes(sec)}分遅れ` : "定時")

/** 行路の列車（便乗も）を時刻順に。from・to は乗務する区間の timeline の番号 */
export function crewLegs(roster, trains, window = null) {
  const byId = new Map(Object.entries(trains || {}).flatMap(([id, train]) => [[id, { id, ...train }], [String(train?.id ?? id), { id, ...train }]]))
  return analyzeRoster(roster || {}, byId).rows
    .filter(row => row.item?.type === "train" && row.train && row.segment && !row.segment.invalid)
    .map(row => {
      const line = timelineOf(row.train, window)
      const find = (name, fallback) => {
        const found = line.findIndex(stop => normalize(stop.name) === normalize(name))
        return found < 0 ? fallback : found
      }
      const from = find(row.segment.from, 0), to = find(row.segment.to, line.length - 1)
      return { key: trainKeyOf(row.train), train: row.train, line: line.slice(from, to + 1), deadhead: row.item.deadhead === true, coupled: row.item.coupled === true }
    })
    .filter(leg => leg.line.length > 1)
    .sort((a, b) => a.line[0].dep - b.line[0].dep)
}

/** 今の担当の列車（legs の番号）。全部終わっていれば -1。運休の列車は飛ばす */
export function currentLeg(legs, sec, delays) {
  return legs.findIndex(leg => {
    const delay = delays.get(leg.key)
    if (delay?.cancelled) return false
    // 終着駅の到着を報告したら、時刻の前でも次の列車へ
    const arrived = delay?.mark?.kind === "arr" && delay.mark.stop === leg.line.at(-1).index && sec >= delay.mark.diaSec - 1
    return !arrived && sec < leg.line.at(-1).arr + (delay?.sec || 0)
  })
}

/** 終点に着いたあと、少しのあいだは前の列車を「直前の列車」として報告できるようにする */
export function previousLeg(legs, index) {
  return index < 0 ? legs.at(-1) || null : legs[index - 1] || null
}

// ---- 通告 ----

export const NOTICE_TYPES = [
  { key: "slow", label: "徐行", section: true, body: ({ section, reason }) => `${reason}${section}は 25km/h 以下で運転してください。` },
  { key: "hold", label: "抑止", section: true, body: ({ section, reason }) => `${reason}${section}の運転を見合わせます。この区間へ発車しないでください。` },
  { key: "resume", label: "運転再開", section: true, body: ({ section }) => `${section}の運転を再開します。前方を確認し、安全を確かめて運転してください。` },
  { key: "cancel", label: "運休", trains: true, body: ({ trains, reason }) => `${reason}${trains}を運休にします。` },
  { key: "track", label: "番線変更", trains: true, body: ({ trains, section }) => `${trains}は、${section}の着発番線を　番線に変更します。` },
  { key: "stop", label: "臨時停車・通過", trains: true, body: ({ trains, section }) => `${trains}は、${section}に臨時停車してください。` },
  { key: "free", label: "自由に書く", body: () => "" },
]
// 通告の見出し。自由に書いたものは、入れた見出し（なければ「連絡」）
export const noticeTitle = notice => notice?.title || (notice?.type !== "free" && NOTICE_TYPES.find(item => item.key === notice?.type)?.label) || "連絡"

/** 送る相手にこの行路が入っているか（to がなければ全員） */
export const isNoticeFor = (notice, rosterIds) => !notice?.to || rosterIds.some(id => notice.to[id] === true)

export function sortedEntries(value) {
  return Object.entries(value || {}).map(([id, item]) => ({ id, ...item })).sort((a, b) => (a.at || 0) - (b.at || 0))
}

/** 防護無線の対象: 発報の時点で走っていた（駅間・停車中・まもなく発車）列車の担当者 */
export function alarmTargets(duties, sec, delays) {
  return duties.flatMap(duty => {
    const index = currentLeg(duty.legs, sec, delays)
    if (index < 0) return []
    const leg = duty.legs[index]
    // 便乗・併結で乗っているだけの人は、列車を止める人ではない
    if (leg.deadhead) return []
    const position = positionOf(leg.line, sec, delays.get(leg.key))
    // 発車まで5分より長い列車は、まだ運転していない
    if (position.phase === "before" && leg.line[0].dep + (delays.get(leg.key)?.sec || 0) - sec > 300) return []
    return [{ ...duty, leg, place: placeOf(leg.line, position) }]
  })
}
