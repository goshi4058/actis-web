// 編成表の計算のテスト
import test from "node:test"
import assert from "node:assert/strict"
import { carNumbers, formationNumber, manualCars, formationList, duplicateFormations } from "../src/fleet/fleetModel.js"

const series = { name: "1000系", numbering: "first", step: 1 }
const variant = { cars: 4, positions: [{ type: "クハ", base: 1000 }, { type: "モハ", base: 1100 }, { type: "モハ", base: 1200 }, { type: "クハ", base: 1300 }] }

test("自動の車番は番台＋何編成目", () => {
  assert.deepEqual(carNumbers(series, variant, { ordinal: 3 }), ["クハ1003", "モハ1103", "モハ1203", "クハ1303"])
  assert.equal(formationNumber(series, variant, { ordinal: 3 }), "1003F")
})

test("1両だけ手入力すると、その号車だけ変わり、ほかは自動のまま", () => {
  const formation = { ordinal: 2, carNumbers: { 2: "モハ1250" } }
  assert.deepEqual(carNumbers(series, variant, formation), ["クハ1002", "モハ1102", "モハ1250", "クハ1302"])
  assert.deepEqual(manualCars(formation, 4), ["", "", "モハ1250", ""])
  // 何編成目を変えても、手入力の号車はそのまま・自動の号車は付け直される
  assert.deepEqual(carNumbers(series, variant, { ...formation, ordinal: 5 }), ["クハ1005", "モハ1105", "モハ1250", "クハ1305"])
})

test("Firebase から配列で返ってきても読める（null は自動）", () => {
  const formation = { ordinal: 1, carNumbers: [null, "モハ1199"] }
  assert.deepEqual(carNumbers(series, variant, formation), ["クハ1001", "モハ1199", "モハ1201", "クハ1301"])
})

test("1号車を手入力すると編成番号もそれに合わせる（編成番号を手で付けていなければ）", () => {
  assert.equal(formationNumber(series, variant, { ordinal: 1, carNumbers: { 0: "クハ1051" } }), "1051F")
  assert.equal(formationNumber(series, variant, { ordinal: 1, number: "TK01", carNumbers: { 0: "クハ1051" } }), "TK01")
})

test("手入力でほかの編成と同じ車番になったら重なりとして出す", () => {
  const fleet = {
    series: { s: { ...series, variants: { v: variant } } },
    formations: {
      a: { seriesId: "s", variantId: "v", ordinal: 1 },
      b: { seriesId: "s", variantId: "v", ordinal: 2, carNumbers: { 1: "モハ1101" } },
    },
  }
  const list = formationList(fleet)
  assert.deepEqual([...duplicateFormations(list)].sort(), ["a", "b"])
  assert.deepEqual(list.find(item => item.id === "b").manual, [false, true, false, false])
})
