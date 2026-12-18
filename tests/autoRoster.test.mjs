// 行路の自動生成のテスト
import test from "node:test"
import assert from "node:assert/strict"
import { buildPieces, generateRosters, dutyToRoster } from "../src/roster/autoRoster.js"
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

test("担当範囲に入らない列車は残り、理由が出る", () => {
  const result = generateRosters(trains, {
    districts: [{ ...district, stations: ["A", "B", "C"] }],
    changeStations: ["A", "D"],
  })
  assert.equal(result.duties.length, 0)
  assert.ok(result.uncovered.every(item => item.reason.includes("担当範囲")))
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
