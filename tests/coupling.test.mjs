// 増結・解結のテスト。fixtures/branch.oud2 の 602（久野山→神塚市）が織本で 71運用を増結し、
// 神塚市で折り返した 701 が織本で解結する形にする
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { branchDestinations, passengerCouplings, carsAt, carsLookup, carsPlan, unitsAt } from "../src/fleet/trainCars.js"
import { packTrain, unpackTrain } from "../src/data/trainCodec.js"

const base = readFileSync(new URL("./fixtures/branch.oud2", import.meta.url), "utf8")
const addOperations = (text, no, lines, edit = row => row) => text.replace(
  new RegExp(`(Ressyabangou=${no}\\r?\\n)(EkiJikoku=.*)`),
  (_, head, row) => `${head}${edit(row)}\n${lines.join("\n")}`
)
const text = addOperations(
  addOperations(base, "602", ["Operation2B=3/625$/01", "Operation3B=1/0$640", "Operation3B.0B=3/635$/71"], row => row.replace("655/$2", "655/$1")),
  "701", ["Operation6A=2/0$1/716", "Operation6A.0A=3/720$"]
)
const parsed = parseOud2(text, "coupling.oud2")
const trains = [...parsed.trains.Kudari, ...parsed.trains.Nobori]
const find = no => trains.find(train => train.trainNo === no)
const carsOf = carsLookup({ opCars: { "01": 4, 71: 2 } })

test("増結車の運用を、折返しの列車まで続けて解結の駅で終える", () => {
  assert.equal(find("602").unyo, "01")
  assert.equal(find("701").unyo, "01")
  assert.deepEqual(find("602").coupledUnits, [{ unyo: "71", fromIndex: 3, toIndex: null }])
  assert.deepEqual(find("701").coupledUnits, [{ unyo: "71", fromIndex: null, toIndex: 6 }])
  assert.deepEqual(find("601").coupledUnits, [])
})

test("駅ごとの両数: 増結の駅から増え、解結の駅で戻る", () => {
  assert.deepEqual(carsPlan(find("602"), carsOf), [{ from: "久野山", cars: 4 }, { from: "織本", cars: 6 }])
  assert.deepEqual(carsPlan(find("701"), carsOf), [{ from: "神塚市", cars: 6 }, { from: "織本", cars: 4 }])
  assert.deepEqual(unitsAt(find("701"), 5), ["01", "71"])
  assert.equal(carsAt(find("701"), 6, carsOf), 4)
})

test("増結車の両数がわからない区間は、少ない数を出さず未定にする", () => {
  const partly = carsLookup({ opCars: { "01": 4 } })
  assert.deepEqual(carsPlan(find("602"), partly), [{ from: "久野山", cars: 4 }, { from: "織本", cars: null }])
})

test("両数は編成表の割り当てを優先する", () => {
  const fleet = {
    series: { s: { name: "1000系", variants: { v: { cars: 8, positions: [] } } } },
    formations: { f: { seriesId: "s", variantId: "v", ordinal: 1 } },
  }
  assert.equal(carsLookup({ fleet, assign: { "01": "f" }, opCars: { "01": 4 } })("01"), 8)
})

test("短い形で保存しても、増結車の運用が残る（null は保存先で消える）", () => {
  const line = { stations: parsed.stations }
  const packed = JSON.parse(JSON.stringify(packTrain(find("701"), "l", line.stations), (key, value) => (value === null ? undefined : value)))
  const restored = unpackTrain(packed, { l: line })
  assert.deepEqual(carsPlan(restored, carsOf), carsPlan(find("701"), carsOf))
})

// ---- 分割・併合 ----
const edit = (source, changes) => changes.reduce((result, [no, lines, change]) => addOperations(result, no, lines, change), source)
const read = source => {
  const result = parseOud2(source, "split.oud2")
  const list = [...result.trains.Kudari, ...result.trains.Nobori]
  return { result, find: no => list.find(train => train.trainNo === no) }
}
const row = value => () => `EkiJikoku=${value}`

// 701 は 01+71 の2編成で神塚市を出て、織本で 731（宮之橋行き）を分ける。731 は織本始発にする
const splitText = edit(base, [
  ["701", ["Operation3B=3/650$/01;71", "Operation6A=2/0$1/715", "Operation6A.0A=5/$3"]],
  ["731", ["Operation8B=5/$0"], row(",,,,,,,,1;718$1,1;724/$0")],
])

test("分割: 切り離した編成が別の列車として走り、運番と記事がつながる", () => {
  const { find: get } = read(splitText)
  const host = get("701"), part = get("731")
  assert.equal(host.unyo, "01")
  assert.deepEqual(host.coupledUnits, [{ unyo: "71", fromIndex: null, toIndex: 6 }])
  assert.equal(part.unyo, "71")
  assert.deepEqual(part.coupledUnits, [])
  assert.deepEqual(host.couplings, [{ kind: "split", rawIndex: 6, station: "織本", trainNo: "731", direction: "Kudari", end: "宮之橋", units: ["71"] }])
  assert.deepEqual(part.splitsTrain, { trainNo: "701", direction: "Kudari", station: "織本", origin: "神塚市" })
  assert.equal(part.previousTrainNo, "")
  assert.equal(host.stations.find(item => item.rawIndex === 6).operationRemarks[0].label, "解結 731レ")
  assert.deepEqual(carsPlan(host, carsOf), [{ from: "神塚市", cars: 6 }, { from: "織本", cars: 4 }])
  assert.equal(carsAt(part, part.stations[0].rawIndex, carsOf), 2)
})

test("分割: 前の編成（列車の運番）を切り離すと、残りの編成の運番と両数になる", () => {
  const { find: get } = read(splitText.replace("2/0$1/715", "2/1$1/715"))
  assert.equal(get("731").unyo, "01")
  assert.equal(get("701").unyoToIndex, 6)
  assert.deepEqual(unitsAt(get("701"), 5), ["01", "71"])
  assert.deepEqual(unitsAt(get("701"), 6), ["71"])
  assert.equal(carsAt(get("701"), 6, carsOf), 2)
})

test("分割: 折返してきた別の列車とは取り違えない", () => {
  // 織本の1番線に 7:10 着で終わる列車があっても、731 は 701 から分かれた列車のまま
  const { find: get } = read(edit(splitText, [["721", [], row(",,,,,,1;710/$1,,")]]))
  assert.equal(get("731").splitsTrain.trainNo, "701")
  assert.notEqual(get("721").nextTrainNo, "731")
})

// 732（宮之橋→織本）が織本で 602 に併合する
const joinText = edit(base, [
  ["602", ["Operation2B=3/625$/01", "Operation3A=1/0$640", "Operation3A.0B=5/$"]],
  ["632", ["Operation0B=3/620$/71", "Operation1A=5/$3"], row("1;/630$0,1;636/$2")],
])

test("併合: ほかから来た列車の編成が、増結した駅から先へ続く", () => {
  const { find: get } = read(joinText)
  const host = get("602"), part = get("632")
  assert.deepEqual(host.coupledUnits, [{ unyo: "71", fromIndex: 3, toIndex: null }])
  assert.deepEqual(host.couplings.map(item => [item.kind, item.trainNo, item.station, item.end]), [["join", "632", "織本", "宮之橋"]])
  assert.equal(part.joinsTrain.trainNo, "602")
  assert.equal(part.joinsTrain.destination, "神塚市")
  assert.equal(part.nextTrainNo, "")
  assert.deepEqual(carsPlan(host, carsOf), [{ from: "久野山", cars: 4 }, { from: "織本", cars: 6 }])
})

test("併合した編成を、折返しの先で別の列車に分ける", () => {
  const text2 = edit(edit(joinText, [["602", [], value => value.replace("655/$2", "655/$1")]]), [
    ["701", ["Operation6A=2/0$1/715", "Operation6A.0A=5/$3"]],
    ["731", ["Operation8B=5/$0"], row(",,,,,,,,1;718$1,1;724/$0")],
  ])
  const { find: get } = read(text2)
  assert.equal(get("602").nextTrainNo, "701")
  assert.deepEqual(get("701").coupledUnits, [{ unyo: "71", fromIndex: null, toIndex: 6 }])
  assert.equal(get("731").unyo, "71")
})

test("相手の列車が見つからない分割でも、残りの両数は減る", () => {
  const { find: get } = read(edit(base, [["701", ["Operation3B=3/650$/01;71", "Operation6A=2/0$1/715", "Operation6A.0A=5/$3"]]]).replace(/Ressyabangou=731[\s\S]*?\n\.\n/, "Ressyabangou=731\n.\n"))
  assert.equal(get("701").couplings, undefined)
  assert.equal(carsAt(get("701"), 6, carsOf), 4)
})

test("増結・解結のないダイヤの結果は変わらない", () => {
  const { find: get } = read(base)
  assert.deepEqual(get("701").coupledUnits, [])
  assert.equal(get("701").couplings, undefined)
  assert.equal(get("701").unyoToIndex, undefined)
})

test("外した2編成を、さらに2本の列車に分ける（Operation6A.0A.0A）", () => {
  const { find: get } = read(edit(base, [
    ["701", ["Operation3B=3/650$/01;71;81", "Operation6A=2/0$2/714", "Operation6A.0A=2/0$1/715,5/$2", "Operation6A.0A.0A=5/$0"]],
    ["731", ["Operation8B=5/$71"], row(",,,,,,,,1;716$1,1;724/$0")],
    ["631", ["Operation8B=5/$81"], row(",,,,,,,,1;720$1,1;727/$0")],
  ]))
  assert.equal(get("731").unyo, "71")
  assert.equal(get("631").unyo, "81")
  assert.deepEqual(get("701").couplings.map(item => [item.trainNo, item.units]), [["731", ["71"]], ["631", ["81"]]])
  assert.deepEqual(unitsAt(get("701"), 6), ["01"])
})

test("連携コードでつながる入区と出区は同じ編成", () => {
  const { find: get } = read(edit(base, [
    ["602", ["Operation2B=3/625$/01", "Operation6A=3/656$K1"]],
    ["701", ["Operation3B=3/658$K1/"]],
  ]))
  assert.equal(get("701").unyo, "01")
  // コード自体を運番にしない
  assert.notEqual(get("602").unyo, "K1")
})

test("OperationNumber（ファイルに書いてある編成の並び）を優先する", () => {
  const { find: get } = read(edit(base, [["701", ["Operation3B=5/$", "OperationNumber3=05;06"]]]))
  assert.equal(get("701").unyo, "05")
  assert.deepEqual(get("701").coupledUnits, [{ unyo: "06", fromIndex: null, toIndex: null }])
  assert.equal(get("701").unitRows, undefined)
})

test("乗る人への案内: 折り返す分割先・終点での切り離し・始発駅での連結", () => {
  const host = (extra = {}) => ({ direction: "Kudari", destination: "久野山", stations: [{ rawIndex: 3 }, { rawIndex: 6 }, { rawIndex: 7 }],
    couplings: [{ kind: "split", rawIndex: 6, station: "織本", direction: "Kudari", end: "宮之橋", units: ["71"], ...extra }] })
  assert.deepEqual(branchDestinations(host(), 3), ["宮之橋"])
  assert.deepEqual(passengerCouplings(host({ direction: "Nobori", end: "神塚市" }), 3).map(item => item.mode), ["cut"])
  assert.deepEqual(passengerCouplings(host({ rawIndex: 7 }), 3), [])
  assert.deepEqual(passengerCouplings(host({ kind: "join", rawIndex: 3 }), 3), [])
  assert.deepEqual(passengerCouplings(host(), 6), [])
})
