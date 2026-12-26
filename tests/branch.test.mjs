// 支線（OuDiaSecond の分岐駅）のテスト。fixtures/branch.oud2:
// 0 神塚空港・1 臨海・2 磯名（分岐用の行 → 4）、3 神塚市〜7 久野山（本線）、8 織本（分岐用の行 → 6）・9 宮之橋
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { throughRoutes } from "../src/utils/boardRoutes.js"
import { buildSegments, departureRowIndex, headingOf } from "../src/utils/branchLines.js"

const parsed = parseOud2(readFileSync(new URL("./fixtures/branch.oud2", import.meta.url), "utf8"), "branch.oud2")
const trains = [...parsed.trains.Kudari, ...parsed.trains.Nobori]
const line = { stations: parsed.stations }
const segments = buildSegments(line, trains)

function headingsAt(name) {
  const result = {}
  for (const train of trains) {
    const index = departureRowIndex(train, row => row.name === name)
    const row = train.stations[index]
    if (!row?.departure) continue
    const label = headingOf(train, index, line, segments)?.label
    ;(result[label] ||= []).push(train.trainNo)
  }
  return result
}

test("分岐用の行（BrunchCoreEkiIndex）を読む", () => {
  assert.equal(parsed.stations[2].branchOf, 4)
  assert.equal(parsed.stations[8].branchOf, 6)
})

test("駅の並びを本線と支線の区間に分ける", () => {
  assert.deepEqual(segments.ranges, [{ lo: 0, hi: 2 }, { lo: 3, hi: 7 }, { lo: 8, hi: 9 }])
})

test("分岐駅では、発車する行（2行のうち発時刻のある方）を使う", () => {
  const train = trains.find(item => item.trainNo === "622")
  const index = departureRowIndex(train, row => row.name === "磯名")
  assert.equal(train.stations[index].stationIndex, 2)
  assert.equal(train.stations[index].departure, "646")
})

test("磯名（空港線の分岐駅）は 久野山・神塚市・神塚空港 の3方面", () => {
  const result = headingsAt("磯名")
  assert.deepEqual(Object.keys(result).sort(), ["久野山方面", "神塚市方面", "神塚空港方面"].sort())
  assert.ok(result["神塚空港方面"].includes("622"))
})

test("織本（宮之橋線の分岐駅）は 久野山・宮之橋・神塚市 の3方面", () => {
  const result = headingsAt("織本")
  assert.deepEqual(Object.keys(result).sort(), ["久野山方面", "宮之橋方面", "神塚市方面"].sort())
  assert.ok(result["宮之橋方面"].includes("631"))
})

test("分岐のない駅は2方面のまま（発車標は上り・下りで出す）", () => {
  assert.equal(Object.keys(headingsAt("中町")).length, 2)
})

test("列車がないときは区切らない", () => {
  assert.deepEqual(buildSegments(line, []).ranges, [{ lo: 0, hi: 9 }])
})

test("別の路線に入る列車は直通先の路線名を出す（入ったあと・同じ路線の中・名前なしでは出さない）", () => {
  const routes = [{ from: "神塚空港", to: "磯名", name: "空港線" }, { from: "神塚市", to: "久野山", name: "本線" }, { from: "織本", to: "宮之橋", name: "宮之橋線" }]
  const through = (no, name, list = routes) => {
    const train = trains.find(item => item.trainNo === no)
    return throughRoutes(train, departureRowIndex(train, row => row.name === name), line, segments, list)
  }
  const toBranch = trains.find(item => item.stations[0].name === "神塚市" && item.stations.at(-1).name === "宮之橋").trainNo
  assert.deepEqual(through(toBranch, "神塚市"), ["宮之橋線"])
  assert.deepEqual(through(toBranch, "織本"), [])
  assert.deepEqual(through(toBranch, "神塚市", []), [])
  const main = trains.find(item => item.stations[0].name === "神塚市" && item.stations.at(-1).name === "久野山").trainNo
  assert.deepEqual(through(main, "神塚市"), [])
})
