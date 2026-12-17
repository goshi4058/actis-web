// OUD2 チェッカー: OUD2 の解析結果（parseOud2 の戻り値）から、ACTIS で困るところを洗い出す。
// 画面を持たない純粋な関数だけにしてある（OUD2アップロード・TrACTIS・将来の単体ツールで共通）。
//
// 戻り値: { issues: [{ level, code, message, dia, trainNo, station }], counts: { error, warn, info } }
//   level: "error"（そのままだと表示や運用が壊れる）/ "warn"（たぶん間違い）/ "info"（知っておくとよいこと）

export const CHECK_LABELS = {
  duplicate: "同じ列車番号",
  "no-number": "列車番号なし",
  "time-order": "時刻の順番",
  "zero-run": "運転時分 0 分",
  "track-overlap": "番線の重なり",
  "short-turn": "折返し時間",
  "no-operation": "運用なし",
  "test-dia": "テスト用のダイヤ",
}

const DAY = 24 * 3600
const DAY_START = 3 * 3600
const MIN_DWELL = 30
const MIN_TURN = 60

// "600" "0600" "60030" → 秒。読めなければ null
export function rawToSec(raw) {
  const digits = String(raw ?? "").replace(/[^0-9]/g, "")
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
  if (![hour, minute, second].every(Number.isFinite)) return null
  return hour * 3600 + minute * 60 + second
}

export function secText(sec) {
  if (sec === null || sec === undefined) return "—"
  const value = ((Math.round(sec) % DAY) + DAY) % DAY
  const text = `${Math.floor(value / 3600)}:${String(Math.floor((value % 3600) / 60)).padStart(2, "0")}`
  return value % 60 ? `${text}:${String(value % 60).padStart(2, "0")}` : text
}

function trainName(train) {
  return train.trainNo ? `${train.trainNo}` : "（番号なし）"
}

function dirName(train) {
  return train.direction === "Nobori" ? "上り" : "下り"
}

// 列車の停車駅ごとの [着, 発]（秒。日付またぎは補正済み）
export function trainStops(train) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  const stops = []
  let previous = null
  for (const row of rows) {
    let arr = rawToSec(row.arrival)
    let dep = rawToSec(row.departure)
    if (arr === null && dep === null && row.isPass) {
      stops.push({ row, name: row.name, track: String(row.track || ""), isPass: true, arr: null, dep: null })
      continue
    }
    const fix = value => {
      if (value === null) return null
      let next = value
      if (previous === null && next < DAY_START) next += DAY
      while (previous !== null && next < previous - DAY / 2) next += DAY
      return next
    }
    arr = fix(arr)
    if (arr !== null) previous = arr
    dep = fix(dep)
    if (dep !== null) previous = dep
    stops.push({ row, name: row.name, track: String(row.track || ""), isPass: Boolean(row.isPass), arr, dep })
  }
  return stops
}

function allTrains(parsed) {
  return [...(parsed?.trains?.Kudari || []), ...(parsed?.trains?.Nobori || [])].filter(train => Array.isArray(train?.stations) && train.stations.length)
}

function diaName(parsed, dia) {
  const diagram = (parsed?.diagrams || []).find(item => Number(item.index) === Number(dia))
  return diagram?.name || (parsed?.diagrams?.length > 1 ? `ダイヤ${Number(dia) + 1}` : "")
}

export function checkParsed(parsed) {
  const issues = []
  const add = (level, code, message, extra = {}) => issues.push({ level, code, message, ...extra })
  const trains = allTrains(parsed)
  const multiDia = (parsed?.diagrams?.length || 0) > 1
  const where = (dia, text) => (multiDia ? `［${diaName(parsed, dia)}］${text}` : text)

  // テスト用らしいダイヤ
  for (const diagram of parsed?.diagrams || []) {
    if (/テスト|試験|test|tmp|仮/i.test(diagram.name || "")) {
      add("info", "test-dia", `ダイヤ「${diagram.name}」はテスト用かもしれません。不要なら取り込むダイヤから外してください`, { dia: diagram.index })
    }
  }

  // 列車番号なし・同じ列車番号
  const byNumber = new Map()
  let noNumber = 0
  for (const train of trains) {
    const dia = Number(train.diaIndex) || 0
    if (!String(train.trainNo || "").trim()) {
      noNumber++
      continue
    }
    const key = `${dia}|${train.direction}|${train.trainNo}`
    if (!byNumber.has(key)) byNumber.set(key, [])
    byNumber.get(key).push(train)
  }
  if (noNumber) {
    add("warn", "no-number", `列車番号のない列車が ${noNumber} 本あります。ACTIS には取り込まれません`)
  }
  for (const list of byNumber.values()) {
    if (list.length < 2) continue
    const first = list[0]
    const starts = list.map(train => {
      const stop = trainStops(train).find(item => item.dep !== null || item.arr !== null)
      return stop ? `${stop.name} ${secText(stop.dep ?? stop.arr)}発` : ""
    }).filter(Boolean)
    add("error", "duplicate", where(first.diaIndex, `${dirName(first)} ${first.trainNo} が ${list.length} 本あります（${starts.join("・")}）。ACTIS では1本しか残りません`), { dia: Number(first.diaIndex) || 0, trainNo: first.trainNo })
  }

  // 列車の中の時刻
  for (const train of trains) {
    const stops = trainStops(train).filter(stop => !stop.isPass || stop.arr !== null || stop.dep !== null)
    let previous = null
    for (const stop of stops) {
      if (stop.arr !== null && stop.dep !== null && stop.dep < stop.arr) {
        add("error", "time-order", where(train.diaIndex, `${dirName(train)} ${trainName(train)}: ${stop.name}の発車（${secText(stop.dep)}）が到着（${secText(stop.arr)}）より前です`), { dia: Number(train.diaIndex) || 0, trainNo: train.trainNo, station: stop.name })
      }
      const time = stop.arr ?? stop.dep
      if (previous && time !== null) {
        const gap = time - previous.time
        if (gap < 0) {
          add("error", "time-order", where(train.diaIndex, `${dirName(train)} ${trainName(train)}: ${previous.name}（${secText(previous.time)}）から${stop.name}（${secText(time)}）へ時刻が戻っています`), { dia: Number(train.diaIndex) || 0, trainNo: train.trainNo, station: stop.name })
        } else if (gap === 0 && previous.name !== stop.name) {
          add("warn", "zero-run", where(train.diaIndex, `${dirName(train)} ${trainName(train)}: ${previous.name}→${stop.name} の運転時分が 0 分です`), { dia: Number(train.diaIndex) || 0, trainNo: train.trainNo, station: stop.name })
        }
      }
      const leave = stop.dep ?? stop.arr
      if (leave !== null) previous = { name: stop.name, time: leave }
    }
  }

  // 折返し（運用のつながり）の時間
  const byDiaNumber = new Map()
  trains.forEach(train => {
    if (!train.trainNo) return
    const key = `${Number(train.diaIndex) || 0}|${train.trainNo}`
    if (!byDiaNumber.has(key)) byDiaNumber.set(key, train)
  })
  const linked = new Set()
  for (const train of trains) {
    if (!train.nextTrainNo) continue
    const next = byDiaNumber.get(`${Number(train.diaIndex) || 0}|${train.nextTrainNo}`)
    if (!next || next === train) continue
    linked.add(`${train.trainNo}>${next.trainNo}`)
    const end = trainStops(train).filter(stop => stop.arr !== null || stop.dep !== null).at(-1)
    const start = trainStops(next).find(stop => stop.arr !== null || stop.dep !== null)
    if (!end || !start) continue
    const endTime = end.arr ?? end.dep
    const startTime = start.dep ?? start.arr
    const gap = startTime - endTime
    if (gap < MIN_TURN) {
      add(gap < 0 ? "error" : "warn", "short-turn", where(train.diaIndex, `${trainName(train)} → ${trainName(next)}: ${end.name}での折返しが ${gap < 0 ? "マイナス" : `${Math.round(gap)} 秒`}です（${secText(endTime)}着 → ${secText(startTime)}発）`), { dia: Number(train.diaIndex) || 0, trainNo: train.trainNo, station: end.name })
    }
  }

  // 同じ駅・同じ番線で、止まっている時間が重なる
  const occupancy = new Map()
  for (const train of trains) {
    const stops = trainStops(train)
    stops.forEach((stop, index) => {
      if (stop.isPass || !stop.track) return
      let start = stop.arr ?? stop.dep
      let end = stop.dep ?? stop.arr
      if (start === null) return
      if (index === stops.length - 1) end = start + MIN_DWELL
      if (index === 0) start = end - MIN_DWELL
      end = Math.max(end, start + MIN_DWELL)
      const key = `${Number(train.diaIndex) || 0}|${stop.name}|${stop.track}`
      if (!occupancy.has(key)) occupancy.set(key, [])
      occupancy.get(key).push({ train, start, end })
    })
  }
  for (const [key, list] of occupancy) {
    list.sort((a, b) => a.start - b.start)
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length && list[j].start < list[i].end; j++) {
        const a = list[i].train
        const b = list[j].train
        if (a === b || linked.has(`${a.trainNo}>${b.trainNo}`) || linked.has(`${b.trainNo}>${a.trainNo}`)) continue
        const [dia, station, track] = key.split("|")
        add("warn", "track-overlap", where(dia, `${station} ${track}番線: ${trainName(a)}（${secText(list[i].start)}〜${secText(list[i].end)}）と ${trainName(b)}（${secText(list[j].start)}〜${secText(list[j].end)}）が重なっています`), { dia: Number(dia), trainNo: a.trainNo, station })
      }
    }
  }

  // 運用のない列車
  const noOperation = trains.filter(train => train.trainNo && !String(train.unyo || "").trim()).length
  if (noOperation) {
    add("info", "no-operation", `運番のない列車が ${noOperation} 本あります。運用一覧では「運用未設定」になります`)
  }

  const counts = { error: 0, warn: 0, info: 0 }
  issues.forEach(issue => { counts[issue.level]++ })
  return { issues, counts, trainCount: trains.length }
}
