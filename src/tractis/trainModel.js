// TrACTIS: 列車を「駅順の時刻の並び」にそろえたモデル
//
// - 時刻は秒（その日の 3:00 より前は翌日として 24 時間を足した値）
// - 列車はダイヤごとに key（"方向:列車番号"）で指す。列車番号が空なら "方向:@始発駅/始発時刻"、
//   同じダイヤに同じ key がもう一つあれば "#2" を付ける。設定ファイルでもこの key を使う
// - 秒の調整は元の時刻からのずれ（秒）で持ち、ここで当てはめる（元の .oud は変えない）

import { buildTrainPath, DAY } from "./trackProposal.js"

export const DIR_NAMES = ["下り", "上り"]

export function hhmm(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return ""
  const value = ((Math.floor(sec / 60) * 60) % DAY + DAY) % DAY
  const hour = Math.floor(value / 3600)
  const minute = Math.floor((value % 3600) / 60)
  return `${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}`
}

// 表示用: 5:47 / 5:47:15（秒があるときだけ、または必ず）
export function clock(sec, withSeconds = false) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return ""
  const value = ((Math.round(sec) % DAY) + DAY) % DAY
  const hour = Math.floor(value / 3600)
  const minute = Math.floor((value % 3600) / 60)
  const second = value % 60
  const base = `${hour}:${String(minute).padStart(2, "0")}`
  return withSeconds || second ? `${base}:${String(second).padStart(2, "0")}` : base
}

// "5:47" "5:47:15" "547" "05:47:15" → 秒。基準の時刻（日付またぎの補正用）に近い日に寄せる
export function parseClock(text, near = null) {
  const value = String(text ?? "").trim()
  if (!value) return null
  let hour, minute, second = 0
  const parts = value.split(":")
  if (parts.length >= 2) {
    hour = Number(parts[0])
    minute = Number(parts[1])
    second = parts.length >= 3 ? Number(parts[2]) : 0
  } else if (/^\d{3,6}$/.test(value)) {
    const digits = value.length % 2 ? `0${value}` : value
    hour = Number(digits.slice(0, 2))
    minute = Number(digits.slice(2, 4))
    second = digits.length >= 6 ? Number(digits.slice(4, 6)) : 0
  } else {
    return null
  }
  if (![hour, minute, second].every(Number.isFinite) || minute > 59 || second > 59) return null
  let sec = hour * 3600 + minute * 60 + second
  if (near !== null && Number.isFinite(near)) {
    while (sec < near - DAY / 2) sec += DAY
    while (sec > near + DAY / 2) sec -= DAY
  }
  return sec
}

export function signed(value) {
  if (!value) return "±0"
  return value > 0 ? `+${value}` : String(value)
}

function trainLabel(train) {
  const number = train.trainNo || "（番号なし）"
  return train.typeShort || train.type ? `${number} ${train.typeShort || train.type}` : number
}

/**
 * parseOud2 の結果からモデルを作る（秒の調整前）。
 */
export function buildModel(parsed) {
  const stations = (parsed?.stations || []).map((station, index) => ({ index, name: station.name || `駅${index + 1}` }))
  const count = stations.length
  const types = (parsed?.trainTypes || []).map((type, index) => ({ index, name: type.name || `種別${index + 1}`, short: type.abbreviation || type.name || "", color: type.JikokuhyouMojiColor || type.trainTypeColor || "" }))
  const all = [...(parsed?.trains?.Kudari || []), ...(parsed?.trains?.Nobori || [])]
  const seen = new Map()
  const trains = []
  for (const [srcIndex, source] of all.entries()) {
    const path = buildTrainPath(source, count)
    if (path.length < 2) continue
    const dir = source.direction === "Nobori" ? 1 : 0
    const dia = Number(source.diaIndex) || 0
    const first = path[0]
    const trainNo = String(source.trainNo || "").trim()
    const id = trainNo || `@${first.station}/${hhmm(first.dep)}`
    let key = `${dir}:${id}`
    const seenKey = `${dia}|${key}`
    const times = (seen.get(seenKey) || 0) + 1
    seen.set(seenKey, times)
    if (times > 1) key = `${key}#${times}`
    const train = {
      key,
      srcIndex, // parsed の [...Kudari, ...Nobori] の何番目か（ACTIS へ書き出すときに元の列車を引く）
      dia,
      dir,
      trainNo,
      typeIndex: source.typeIndex,
      type: source.type || "",
      typeShort: source.typeShort || "",
      color: source.JikokuhyouMojiColor || source.trainTypeColor || "",
      points: path.map(point => ({
        station: point.station,
        isPass: Boolean(point.isPass),
        isStart: Boolean(point.isStart),
        isEnd: Boolean(point.isEnd),
        estimated: Boolean(point.estimated),
        arr: point.arr,
        dep: point.dep,
      })),
    }
    train.label = trainLabel(train)
    trains.push(train)
  }
  return finishModel({ stations, types, trains })
}

function firstDep(train) {
  return train.points[0].dep ?? train.points[0].arr ?? 0
}

function finishModel(model) {
  const byKey = new Map()
  const byDia = new Map()
  for (const train of model.trains) {
    train.first = train.points[0]
    train.last = train.points[train.points.length - 1]
    train.start = firstDep(train)
    train.end = train.last.arr ?? train.last.dep ?? train.start
    byKey.set(`${train.dia}|${train.key}`, train)
    if (!byDia.has(train.dia)) byDia.set(train.dia, [])
    byDia.get(train.dia).push(train)
  }
  byDia.forEach(list => list.sort((a, b) => a.start - b.start || a.dir - b.dir))
  return { ...model, byKey, byDia }
}

export function trainsOf(model, dia) {
  return model?.byDia.get(Number(dia) || 0) || []
}

export function findTrain(model, dia, key) {
  return model?.byKey.get(`${Number(dia) || 0}|${key}`) || null
}

/**
 * 秒の調整を当てはめたモデル。各駅の oArr / oDep に元の時刻を残す。
 * seconds = { [dia]: { [trainKey]: { [station]: [着のずれ, 発のずれ] } } }
 */
export function applySeconds(model, seconds) {
  const trains = model.trains.map(train => {
    const adjust = seconds?.[train.dia]?.[train.key]
    const points = train.points.map(point => {
      const delta = adjust?.[point.station]
      const da = Number(delta?.[0]) || 0
      const dd = Number(delta?.[1]) || 0
      return {
        ...point,
        oArr: point.arr,
        oDep: point.dep,
        da,
        dd,
        arr: point.arr === null ? null : point.arr + da,
        dep: point.dep === null ? null : point.dep + dd,
      }
    })
    return { ...train, points }
  })
  return finishModel({ ...model, trains })
}

// 列車の中で時刻が逆になっているところ（秒の調整で起きうる）
export function timeProblems(train) {
  const problems = []
  let previous = null
  for (const point of train.points) {
    if (point.arr !== null && point.dep !== null && point.dep < point.arr) problems.push({ station: point.station, kind: "dwell" })
    const time = point.arr ?? point.dep
    if (previous !== null && time !== null && time < previous) problems.push({ station: point.station, kind: "order" })
    previous = point.dep ?? point.arr ?? previous
  }
  return problems
}

// 列車がその駅で止まっている・通っている時刻
export function pointAt(train, station) {
  return train.points.find(point => point.station === station) || null
}
