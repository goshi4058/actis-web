// 支線（OuDiaSecond の分岐駅）のテスト。fixtures/branch.oud2:
// 0 神塚空港・1 臨海・2 磯名（分岐用の行 → 4）、3 神塚市〜7 久野山（本線）、8 織本（分岐用の行 → 6）・9 宮之橋
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { pathBetween, routeInfo, routeMapOf } from "../src/utils/boardRoutes.js"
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

const between = (from, to) => trains.find(item => item.stations[0].name === from && item.stations.at(-1).name === to)
const info = (train, name, routes) => routeInfo(train, departureRowIndex(train, row => row.name === name), line, segments, routeMapOf(routes, line, segments))

test("別の路線に入る列車は直通先の路線名を出す（入ったあと・同じ路線の中・名前なしでは出さない）", () => {
  const routes = [{ from: "神塚空港", to: "磯名", name: "空港線" }, { from: "神塚市", to: "久野山", name: "本線" }, { from: "織本", to: "宮之橋", name: "宮之橋線" }]
  const toBranch = between("神塚市", "宮之橋")
  assert.deepEqual(info(toBranch, "神塚市", routes), { route: "本線", through: ["宮之橋線"] })
  assert.deepEqual(info(toBranch, "織本", routes), { route: "宮之橋線", through: [] })
  assert.deepEqual(info(toBranch, "神塚市", []), { route: "", through: [] })
  assert.deepEqual(info(between("神塚市", "久野山"), "神塚市", routes), { route: "本線", through: [] })
})

test("路線の区間は自由に選べる: 本線の途中で分ける・支線にまたがる・重なったら短い方・向きは問わない", () => {
  const split = [{ from: "織本", to: "神塚市", name: "市内線" }, { from: "織本", to: "久野山", name: "山線" }]
  assert.deepEqual(info(between("神塚市", "久野山"), "神塚市", split), { route: "市内線", through: ["山線"] })
  assert.deepEqual(info(between("神塚市", "久野山"), "織本", split), { route: "山線", through: [] })
  const across = [{ from: "神塚市", to: "宮之橋", name: "宮之橋線" }]
  assert.deepEqual(info(between("神塚市", "宮之橋"), "神塚市", across), { route: "宮之橋線", through: [] })
  assert.deepEqual(info(between("神塚市", "久野山"), "織本", across), { route: "", through: [] })
  const nested = [{ from: "中町", to: "織本", name: "短い方" }, { from: "神塚市", to: "久野山", name: "本線" }]
  assert.equal(info(between("神塚市", "久野山"), "中町", nested).route, "短い方")
  assert.equal(pathBetween(line.stations, segments, "織本", "織本"), null)
  assert.equal(pathBetween(line.stations, segments, "織本", "ない駅"), null)
})

test("分岐用の行が空欄で、本線の行から支線へ直接飛ぶ列車でも、本線と支線を分ける", () => {
  // 分岐用の行（2 磯名・8 織本）を列車から除く＝本線の行から支線の次の駅へ続く書き方
  const direct = trains
    .filter(train => train.stations.some(row => row.stationIndex === 4) || train.stations.some(row => row.stationIndex === 6))
    .map(train => ({ ...train, stations: train.stations.filter(row => row.stationIndex !== 2 && row.stationIndex !== 8) }))
  const result = buildSegments(line, direct)
  assert.deepEqual(result.ranges, [{ lo: 0, hi: 2 }, { lo: 3, hi: 7 }, { lo: 8, hi: 9 }])
  const train = direct.find(item => item.stations[0].name === "神塚市" && item.stations.at(-1).name === "宮之橋")
  const at = name => departureRowIndex(train, row => row.name === name)
  assert.equal(headingOf(train, at("織本"), line, result).label, "宮之橋方面")
  assert.equal(headingOf(train, at("神塚市"), line, result).label, "久野山方面")
  const map = routeMapOf([{ from: "神塚市", to: "久野山", name: "本線" }, { from: "織本", to: "宮之橋", name: "宮之橋線" }], line, result)
  assert.deepEqual(routeInfo(train, at("神塚市"), line, result, map), { route: "本線", through: ["宮之橋線"] })
  assert.equal(routeInfo(train, at("織本"), line, result, map).route, "宮之橋線")
})
