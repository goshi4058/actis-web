// 行路の自動生成のテスト
import test from "node:test"
import assert from "node:assert/strict"
import { buildPieces, generateRosters, dutyToRoster, applyCrossings, isShortDuty } from "../src/roster/autoRoster.js"
import { analyzeRoster, parseTime } from "../src/utils/rosterCalc.js"

const hm = minutes => {
  const m = ((minutes % 1440) + 1440) % 1440
  return `${Math.floor(m / 60)}${String(m % 60).padStart(2, "0")}`
}

// A（車庫・出勤駅）〜B〜C〜D の路線。各運用が A⇔D を往復する（片道 30 分、折返し 10 分）
function makeTrains({ operations = 4, start = 6 * 60, trips = 12, headway = 20 } = {}) {
  const trains = []
  const names = ["A", "B", "C", "D"]
  for (let op = 0; op < operations; op++) {
    let t = start + op * headway
    for (let trip = 0; trip < trips; trip++) {
      const down = trip % 2 === 0
      const order = down ? names : [...names].reverse()
      const no = `${down ? "" : "1"}${op + 1}${String(trip).padStart(2, "0")}`
      const stations = order.map((name, index) => ({
        name,
        arrival: index === 0 ? "" : hm(t + index * 10),
        departure: index === order.length - 1 ? "" : hm(t + index * 10 + (index === 0 ? 0 : 1)),
      }))
      trains.push({ id: `ds_${down ? "Kudari" : "Nobori"}_${no}`, trainNo: no, direction: down ? "Kudari" : "Nobori", unyo: `0${op + 1}`, stations })
      t += 30 + 10
    }
  }
  return trains
}

const trains = makeTrains()
const byId = new Map(trains.map(train => [train.id, train]))
const district = { id: "a", name: "A乗務区", depots: ["A"], stations: [] }

test("交代できる駅で区切ってピースにする（A・D で交代、B・C は乗ったまま）", () => {
  const pieces = buildPieces(trains, ["A", "D"])
  // 1列車＝A→D か D→A の1ピース
  assert.equal(pieces.length, trains.length)
  assert.ok(pieces.every(piece => ["A", "D"].includes(piece.startStation) && ["A", "D"].includes(piece.endStation)))
  // 交代できる駅が A だけなら、D での折返しは乗ったまま → 往復で1ピース
  const roundTrips = buildPieces(trains, ["A"])
  assert.equal(roundTrips.length, trains.length / 2)
  assert.equal(roundTrips[0].segments.length, 2)
})

test("途中駅（B）でも交代できるようにすると、列車の途中で区切る", () => {
  const pieces = buildPieces(trains, ["A", "B", "D"])
  assert.equal(pieces.length, trains.length * 2)
})

test("全列車を埋める: すべてのピースが行路に入り、条件を守る", () => {
  const result = generateRosters(trains, {
    mode: "cover",
    districts: [district],
    changeStations: ["A"],
    maxDutyHours: 9,
    maxDriveHours: 7,
    maxContinuousHours: 4,
    breakMinutes: 40,
  })
  assert.equal(result.uncovered.length, 0, JSON.stringify(result.uncovered.map(item => item.reason)))
  assert.equal(result.stats.covered, trains.length)
  for (const duty of result.duties) {
    assert.equal(duty.signOnStation, "A")
    assert.equal(duty.signOffStation, "A")
    assert.ok(duty.duty <= 9 * 60, `${duty.name} 拘束 ${duty.duty}`)
    assert.ok(duty.drive <= 7 * 60)
  }
})

test("連続乗務の上限を超えるときは、休憩を挟むか行路を分ける", () => {
  const result = generateRosters(trains, {
    districts: [district],
    changeStations: ["A"],
    maxContinuousHours: 2, // 往復 1時間10分 → 2往復は続けられない
    breakMinutes: 20,
    maxDutyHours: 10,
  })
  for (const duty of result.duties) {
    let continuous = 0
    let previous = null
    for (const piece of duty.pieces) {
      const tookBreak = duty.breaks.some(item => item.end === piece.start)
      continuous = (previous === null || tookBreak ? 0 : continuous + (piece.start - previous)) + (piece.end - piece.start)
      assert.ok(continuous <= 120, `${duty.name}: 連続 ${continuous}分`)
      previous = piece.end
    }
  }
})

test("担当範囲の端の駅で自動で交代し、範囲の外の部分だけが残る", () => {
  const result = generateRosters(trains, {
    districts: [{ ...district, stations: ["A", "B", "C"] }],
    changeStations: ["A", "D"],
  })
  assert.deepEqual(result.autoChange, ["C"])
  assert.ok(result.duties.length > 0)
  assert.ok(result.duties.every(duty => duty.pieces.every(piece => piece.stations.every(name => name !== "D"))))
  assert.ok(result.uncovered.length > 0)
  assert.ok(result.uncovered.every(item => item.reason.includes("担当範囲") && item.piece.stations.includes("D")))
})

test("便乗で送り込む: 乗務を終えた駅に次の列車がなければ、ほかの駅へ便乗して続ける", () => {
  // 担当は B→C の区間列車だけ。C から B へ戻る列車はなく、範囲外の H を通る（C→H・H→B）。出勤駅は H
  const make = (id, no, unyo, stops) => ({ id, trainNo: no, unyo, stations: stops.map(([name, arr, dep]) => ({ name, arrival: arr === null ? "" : hm(arr), departure: dep === null ? "" : hm(dep) })) })
  const list = []
  for (let i = 0; i < 40; i++) {
    const t = 5 * 60 + i * 15
    list.push(make(`p${i}`, `P${i}`, "", [["C", null, t], ["H", t + 10, null]]))
    list.push(make(`q${i}`, `Q${i}`, "", [["H", null, t], ["B", t + 10, null]]))
  }
  for (let i = 0; i < 6; i++) {
    const t = 6 * 60 + i * 60
    list.push(make(`s${i}`, `S${i}`, "", [["B", null, t], ["C", t + 12, null]]))
  }
  const map = new Map(list.map(train => [train.id, train]))
  const result = generateRosters(list, {
    districts: [{ id: "x", name: "区間", depots: ["H"], stations: ["B", "C"] }],
    changeStations: ["B", "C"],
    maxContinuousHours: 6,
  })
  // S は全部 B 発 → C 着なので、次の S のために C から H 経由で B へ便乗で戻る
  const covered = new Set(result.duties.flatMap(duty => duty.pieces.flatMap(piece => piece.segments.map(s => s.trainId))))
  for (let i = 0; i < 6; i++) assert.ok(covered.has(`s${i}`), `S${i} が入っていない`)
  assert.equal(result.duties.length, 1)
  const duty = result.duties[0]
  assert.ok(duty.links.filter(Boolean).length >= 5)
  const roster = dutyToRoster(duty, map)
  const analysis = analyzeRoster(roster, map)
  assert.equal(analysis.stats.driving, duty.drive)
  // 時刻順に並んでいる
  const times = analysis.rows.filter(row => row.item.type === "train").map(row => row.start)
  assert.deepEqual(times, [...times].sort((a, b) => a - b))
  assert.deepEqual([...analysis.issues, ...analysis.rows.flatMap(row => row.issues)].filter(issue => issue.level !== "info").map(issue => issue.text), [])
})

test("出勤時間の幅を外れるピースからは行路を始めない", () => {
  const result = generateRosters(trains, {
    districts: [{ ...district, signOnFrom: "7:00" }],
    changeStations: ["A"],
  })
  assert.ok(result.duties.every(duty => duty.signOn >= parseTime("7:00")))
})

test("枠を埋める: 枠の時間の中で、出勤駅に戻ってくる", () => {
  const result = generateRosters(trains, {
    mode: "frames",
    districts: [district],
    changeStations: ["A"],
    frames: [{ name: "1行路", district: "a", station: "A", signOn: "5:30", signOff: "10:00" }, { name: "2行路", district: "a", station: "A", signOn: "9:30", signOff: "17:00" }],
  })
  assert.equal(result.duties.length, 2)
  const [first, second] = result.duties
  assert.ok(first.signOff <= parseTime("10:00"))
  assert.ok(second.pieces[0].start >= parseTime("9:30") + 15)
  // 同じピースを2つの枠に入れない
  const ids = result.duties.flatMap(duty => duty.pieces.map(piece => piece.id))
  assert.equal(new Set(ids).size, ids.length)
})

test("行路組み立ての形にすると、自動チェックで重なり・つながりの誤りが出ない", () => {
  const result = generateRosters(trains, { districts: [district], changeStations: ["A"], breakMinutes: 30 })
  for (const duty of result.duties) {
    const roster = dutyToRoster(duty, byId, 0)
    assert.equal(roster.draft, true)
    assert.equal(roster.items[0].type, "report")
    assert.equal(roster.items.at(-1).type, "finish")
    const analysis = analyzeRoster(roster, byId, { minConnection: 5, maxDutyHours: 9 })
    const all = [...analysis.issues, ...analysis.rows.flatMap(row => row.issues || [])]
    assert.equal(analysis.counts.error, 0, `${duty.name}: ${all.filter(issue => issue.level === "error").map(issue => issue.message || issue.text).join(" / ")}`)
    assert.equal(analysis.counts.warn, 0, `${duty.name}: ${all.filter(issue => issue.level === "warn").map(issue => issue.message || issue.text).join(" / ")}`)
  }
})

test("行路の長さをそろえる: 行路の数は増やさずに、短い行路を減らす", () => {
  const many = makeTrains({ operations: 4, trips: 24 })
  const options = { districts: [district], changeStations: ["A", "D"], breakMinutes: 40 }
  const plain = generateRosters(many, { ...options, balance: false })
  const even = generateRosters(many, { ...options, balance: true })
  assert.equal(even.uncovered.length, plain.uncovered.length)
  assert.ok(even.duties.length <= plain.duties.length)
  const spread = result => {
    const lengths = result.duties.map(duty => duty.duty)
    return Math.max(...lengths) - Math.min(...lengths)
  }
  assert.ok(spread(even) < spread(plain), `${spread(even)} < ${spread(plain)}`)
  // そろえたあとも、行路組み立ての自動チェックで誤りが出ない
  const allById = new Map(many.map(train => [train.id, train]))
  for (const duty of even.duties) {
    const analysis = analyzeRoster(dutyToRoster(duty, allById, 0), allById, { minConnection: 5, maxDutyHours: 9 })
    assert.equal(analysis.counts.error, 0, duty.name)
  }
})

// 本線 A〜B〜C と、B から分かれる支線 B〜E。支線区は A に出勤し、支線（B〜E）だけを担当する
function branchTrains() {
  const list = []
  const make = (id, no, unyo, stops) => list.push({
    id, trainNo: no, unyo,
    stations: stops.map(([name, arr, dep]) => ({ name, arrival: arr === null ? "" : hm(arr), departure: dep === null ? "" : hm(dep) })),
  })
  // 本線（A→C / C→A）を 30 分ごと
  for (let i = 0; i < 30; i++) {
    const t = 5 * 60 + i * 30
    make(`m_d${i}`, `M${i}`, "", [["A", null, t], ["B", t + 10, t + 11], ["C", t + 25, null]])
    make(`m_u${i}`, `M1${i}`, "", [["C", null, t], ["B", t + 14, t + 15], ["A", t + 25, null]])
  }
  // 支線 B⇔E を1運用で往復（片道 20 分、折返し 10 分）
  let t = 6 * 60
  for (let i = 0; i < 16; i++) {
    const down = i % 2 === 0
    make(`b${i}`, `B${i}`, "支線01", down ? [["B", null, t], ["E", t + 20, null]] : [["E", null, t], ["B", t + 20, null]])
    t += 30
  }
  return list
}

test("便乗: 担当範囲（支線）に出勤駅がなくても、本線の列車に便乗して行き来する", () => {
  const all = branchTrains()
  const map = new Map(all.map(train => [train.id, train]))
  const branchOnly = all.filter(train => train.id.startsWith("b"))
  const base = {
    mode: "cover",
    districts: [{ id: "s", name: "支線区", depots: ["A"], stations: ["B", "E"] }],
    changeStations: ["B", "E"],
    maxDutyHours: 9, maxDriveHours: 7, maxContinuousHours: 4, breakMinutes: 40,
  }
  // 便乗なし → 出勤駅 A から始まる支線の列車がないので何も作れない
  const none = generateRosters(all, { ...base, allowDeadhead: false })
  assert.equal(none.duties.length, 0)
  // 便乗あり → 支線の列車がすべて入る
  const result = generateRosters(all, base)
  assert.ok(result.duties.length > 0)
  const covered = new Set(result.duties.flatMap(duty => duty.pieces.flatMap(piece => piece.segments.map(s => s.trainId))))
  for (const train of branchOnly) assert.ok(covered.has(train.id), `${train.trainNo} が入っていない`)
  // 本線の列車は乗務しない（担当範囲外）
  assert.ok([...covered].every(id => id.startsWith("b")))
  for (const duty of result.duties) {
    assert.equal(duty.signOnStation, "A")
    assert.equal(duty.signOffStation, "A")
    assert.ok(duty.deadheadIn && duty.deadheadOut)
    assert.ok(duty.duty <= 9 * 60)
    // 行路組み立ての形: 便乗は deadhead 付きの列車で、乗務時間には数えない
    const roster = dutyToRoster(duty, map)
    const rides = roster.items.filter(item => item.deadhead)
    assert.ok(rides.length >= 2)
    assert.equal(rides[0].endDutyStation, "B")
    const analysis = analyzeRoster(roster, map)
    assert.equal(analysis.stats.driving, duty.drive)
    assert.ok(analysis.stats.deadhead > 0)
    assert.deepEqual([...analysis.issues, ...analysis.rows.flatMap(row => row.issues)].filter(issue => issue.level !== "info").map(issue => issue.text), [])
  }
})

test("便乗: 1回の便乗の長さの上限を超えるなら使わない", () => {
  const all = branchTrains()
  const result = generateRosters(all, {
    mode: "cover",
    districts: [{ id: "s", name: "支線区", depots: ["A"], stations: ["B", "E"] }],
    changeStations: ["B", "E"],
    maxDeadheadMinutes: 5, // A→B は 10 分かかる
  })
  assert.equal(result.duties.length, 0)
  assert.match(result.uncovered.find(item => item.piece.startStation === "E" || item.piece.endStation === "E").reason, /便乗/)
})

// 作った行路が、行路組み立てのチェック（警告・エラー）に引っかからない
function checkProblems(list, conditions, settings = { minConnection: 5, maxDutyHours: 9 }) {
  const map = new Map(list.map(train => [train.id, train]))
  const result = generateRosters(list, conditions)
  const problems = result.duties.flatMap(duty => {
    const analysis = analyzeRoster(dutyToRoster(duty, map), map, settings)
    return [...analysis.issues, ...analysis.rows.flatMap(row => row.issues)].filter(issue => issue.level !== "info").map(issue => `${duty.name}: ${issue.text}`)
  })
  return { result, problems }
}

test("行路組み立てのチェック: 途中駅で交代・夜（4:00 をまたぐ出勤）・範囲の分割でも警告なし", () => {
  const cases = [
    [makeTrains({ trips: 24 }), { districts: [district], changeStations: ["A", "B", "D"] }],
    [makeTrains({ trips: 30, start: 17 * 60 }), { districts: [{ ...district, depots: ["A", "D"] }], changeStations: ["A", "D"] }],
    [makeTrains({ trips: 24 }), { districts: [{ ...district, stations: ["A", "B", "C"] }, { id: "d", name: "D", depots: ["D"], stations: ["C", "D"] }], changeStations: ["A", "D"] }],
  ]
  for (const [list, conditions] of cases) {
    const { result, problems } = checkProblems(list, conditions)
    assert.ok(result.duties.length > 0)
    assert.deepEqual(problems, [])
  }
})

test("行路組み立てのチェック: 同じ運用の短い折返し（2分）にそのまま乗るのは注意にしない", () => {
  const list = []
  for (let op = 0; op < 3; op++) {
    let t = 6 * 60 + op * 20
    for (let i = 0; i < 20; i++) {
      const down = i % 2 === 0
      const stops = down ? [["A", null, t], ["D", t + 30, null]] : [["D", null, t], ["A", t + 30, null]]
      list.push({ id: `t${op}_${i}`, trainNo: `${op}${i}`, unyo: `0${op}`, stations: stops.map(([name, arr, dep]) => ({ name, arrival: arr === null ? "" : hm(arr), departure: dep === null ? "" : hm(dep) })) })
      t += 32
    }
  }
  const { result, problems } = checkProblems(list, { districts: [district], changeStations: ["A"] })
  assert.ok(result.duties.length > 0)
  assert.deepEqual(problems, [])
})

test("行路組み立てのチェック: 秒のある着時刻と同じ分に休憩を始めても「重なっている」にしない", () => {
  const train = { id: "x1", trainNo: "101", stations: [{ name: "A", arrival: "", departure: "6:00:00" }, { name: "B", arrival: "6:28:30", departure: "" }] }
  const next = { id: "x2", trainNo: "102", stations: [{ name: "B", arrival: "", departure: "7:30:15" }, { name: "A", arrival: "7:58:45", departure: "" }] }
  const map = new Map([[train.id, train], [next.id, next]])
  const roster = { items: [
    { type: "report", station: "A", time: "5:45" },
    { type: "train", trainId: "x1" },
    { type: "break", station: "B", time: "6:28", endTime: "7:30" },
    { type: "train", trainId: "x2" },
    { type: "finish", station: "A", time: "7:58" },
  ] }
  const analysis = analyzeRoster(roster, map, { minConnection: 5 })
  assert.deepEqual([...analysis.issues, ...analysis.rows.flatMap(row => row.issues)].filter(issue => issue.level !== "info").map(issue => issue.text), [])
})

test("乗務区またぎ: 短い行路を直す案を出し、選ぶと短い行路が減る（相手の行路は短くしない）", () => {
  const list = makeTrains({ trips: 13 })
  const map = new Map(list.map(train => [train.id, train]))
  const conditions = {
    districts: [{ id: "a", name: "A区", depots: ["A"], stations: ["A", "B", "C"] }, { id: "d", name: "D区", depots: ["D"], stations: ["C", "D"] }],
    changeStations: ["A", "D"],
  }
  const off = generateRosters(list, { ...conditions, crossDistrict: "off" })
  assert.equal(off.proposals.length, 0)
  const base = generateRosters(list, conditions) // 既定は "ask"
  const shortCount = result => result.duties.filter(duty => isShortDuty(result.c, duty)).length
  assert.ok(base.proposals.length > 0)
  assert.equal(base.applied.length, 0)
  const after = applyCrossings(base, base.proposals.map(item => item.id))
  assert.ok(shortCount(after) < shortCount(base))
  assert.ok(after.uncovered.length <= base.uncovered.length)
  // 行路組み立てのチェックにも引っかからない。またいだ列車には印
  let crossed = 0
  for (const duty of after.duties) {
    const roster = dutyToRoster(duty, map)
    crossed += roster.items.filter(item => item.crossDistrict).length
    const analysis = analyzeRoster(roster, map, { minConnection: 5 })
    assert.deepEqual([...analysis.issues, ...analysis.rows.flatMap(row => row.issues)].filter(issue => issue.level !== "info").map(issue => issue.text), [])
  }
  assert.ok(crossed > 0)
  // "on" は案をそのまま使う
  const on = generateRosters(list, { ...conditions, crossDistrict: "on" })
  assert.equal(on.applied.length, on.proposals.length)
  assert.equal(shortCount(on), shortCount(after))
})
