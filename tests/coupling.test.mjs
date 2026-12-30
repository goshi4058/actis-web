// 増結・解結のテスト。fixtures/branch.oud2 の 602（久野山→神塚市）が織本で 71運用を増結し、
// 神塚市で折り返した 701 が織本で解結する形にする
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { carsAt, carsLookup, carsPlan, unitsAt } from "../src/fleet/trainCars.js"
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
