import test from "node:test"
import assert from "node:assert/strict"
import { crewLegs } from "../src/event/runState.js"
import { hasRosters, unitRosters } from "../src/event/unitRosters.js"

const train = (trainNo, unyo, names, start, extra = {}) => ({
  trainNo, unyo, direction: "Kudari",
  stations: names.map((name, i) => ({ name, rawIndex: i, arrival: i ? `7${start + i * 5}` : "", departure: i < names.length - 1 ? `7${start + i * 5}` : "", stopType: "1" })),
  ...extra,
})
const view = (trains, id) => crewLegs(unitRosters(trains)[id], trains).map(leg => `${leg.train.trainNo}${leg.coupled ? "*" : ""} ${leg.line[0].name}-${leg.line.at(-1).name}`)

test("行路の有無: 列車の入った行路が1つでもあれば行路を使う", () => {
  assert.equal(hasRosters(null), false)
  assert.equal(hasRosters({ r: { name: "1行路", items: [{ type: "report" }] } }), false)
  assert.equal(hasRosters({ r: { items: [{ type: "train", trainId: "x" }] } }), true)
})

test("運用ごとの担当: 時刻順に並び、運用のない列車は折返しごとにまとまる", () => {
  const trains = { c: train("703", "01", ["A", "B"], 40), a: train("701", "01", ["A", "B"], 10), x: train("801", "", ["A", "B"], 20, { nextTrainNo: "802" }), y: train("802", "運用未設定", ["B", "A"], 30) }
  const rosters = unitRosters(trains)
  assert.deepEqual(Object.values(rosters).map(item => item.name).sort(), ["01運用", "801列車"])
  assert.deepEqual(view(trains, "unit_01運用"), ["701 A-B", "703 A-B"])
  assert.deepEqual(view(trains, "unit_801列車"), ["801 A-B", "802 B-A"])
})

test("併結: 運転するのは本体の担当。本体が離れたら残った編成の担当に代わる", () => {
  const trains = { a: train("701", "01", ["A", "B", "C", "D"], 10, { coupledUnits: [{ unyo: "71", fromIndex: 1, toIndex: null }] }) }
  assert.deepEqual(view(trains, "unit_01運用"), ["701 A-D"])
  assert.deepEqual(view(trains, "unit_71運用"), ["701* B-D"])
  const cut = { a: { ...trains.a, unyoToIndex: 2 } }
  assert.deepEqual(view(cut, "unit_01運用"), ["701 A-C"])
  assert.deepEqual(view(cut, "unit_71運用"), ["701* B-C", "701 C-D"])
})
