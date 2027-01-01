import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { currentLeg, delayFromMark, delaysOf, markChoices, positionOf, timelineOf, trainKeyOf } from "../src/event/runState.js"
import { placeTrain, stationTracks, tidLayout } from "../src/event/tidLayout.js"

const H = 3600
const train = { trainNo: "701", unyo: "01", direction: "Kudari", stations: [["A", "", "700"], ["B", "705", "706"], ["C", "", "708", true], ["D", "712", ""]].map(([name, arrival, departure, pass], rawIndex) => ({ name, arrival, departure, rawIndex, isPass: Boolean(pass), stopType: pass ? "2" : "1" })) }
const line = timelineOf(train)
const at = (sec, state) => { const p = positionOf(line, sec, state); return [p.phase, p.at, p.to, p.next] }

test("到着・出発の報告から遅れを求める", () => {
  // 7:05 着・7:06 発の駅に 7:05:30 に着いた → 停車時間で取り戻せる
  assert.equal(delayFromMark(line[1], "arr", 7 * H + 330), 0)
  // 7:07:00 に着いた → 20秒停まって 7:07:20 発 = 80秒遅れ
  assert.equal(delayFromMark(line[1], "arr", 7 * H + 420), 80)
  assert.equal(delayFromMark(line[1], "dep", 7 * H + 390), 30)
  assert.equal(delayFromMark(line[3], "arr", 7 * H + 900), 180)
  // 早く着いても・早く出ても、早発の扱いにはしない
  assert.equal(delayFromMark(line[1], "dep", 7 * H + 300), 0)
})

test("報告した駅に位置を合わせる。その先はダイヤどおりに進む", () => {
  const arrived = { sec: 0, mark: { stop: 1, kind: "arr", diaSec: 7 * H + 240 } }
  assert.deepEqual(at(7 * H + 250, { sec: 0 }), ["run", 0, 1, 1])
  assert.deepEqual(at(7 * H + 250, arrived), ["stop", 1, null, 1])
  assert.deepEqual(at(7 * H + 400, arrived), ["run", 1, 2, 3])
  // 早く出発: ダイヤではまだ停車中でも、駅の先へ（次の駅は通過駅を飛ばす）
  assert.deepEqual(at(7 * H + 330, { sec: 0, mark: { stop: 1, kind: "dep", diaSec: 7 * H + 320 } }), ["run", 1, 2, 3])
  // 時計を報告の前に戻したら使わない
  assert.deepEqual(at(7 * H + 100, arrived), ["run", 0, 1, 1])
  // 終着駅に早く着いた
  assert.equal(at(7 * H + 700, { sec: 0, mark: { stop: 3, kind: "arr", diaSec: 7 * H + 690 } })[0], "done")
})

test("報告できるものは、走行中は前の駅の出発と次の駅の到着", () => {
  const names = sec => markChoices(line, positionOf(line, sec, null)).map(item => `${line[item.index].name}${item.kind}`)
  assert.deepEqual(names(7 * H - 10), ["Adep"])
  assert.deepEqual(names(7 * H + 330), ["Barr", "Bdep"])
  assert.deepEqual(names(7 * H + 600), ["Bdep", "Darr"])
  assert.deepEqual(names(8 * H), [])
})

test("終着駅の到着を報告したら、時刻の前でも次の列車に移る", () => {
  const legs = [{ key: trainKeyOf(train), line }, { key: "x", line: timelineOf({ ...train, stations: train.stations.map(row => ({ ...row, arrival: row.arrival && `8${row.arrival.slice(1)}`, departure: row.departure && `8${row.departure.slice(1)}` })) }) }]
  const marks = { Kudari_701: { stop: 3, kind: "arr", diaSec: 7 * H + 690 } }
  assert.equal(currentLeg(legs, 7 * H + 700, delaysOf([train], {}, {}, null)), 0)
  assert.equal(currentLeg(legs, 7 * H + 700, delaysOf([train], {}, {}, null, marks)), 1)
})

test("TID: 番線の並びと本線（下りをいつも上にそろえる）", () => {
  const view = stationTracks({ tracks: ["1", "2", "3"], downMain: "2", upMain: "0" })
  assert.deepEqual(view.tracks.map(item => [item.name, item.lane]), [["1", 2], ["2", 1], ["3", 0]])
  assert.deepEqual([view.down, view.up], [0, 2])
  assert.deepEqual(stationTracks({}).tracks.length, 2)
})

test("TID: 支線と分岐駅、番線と駅間の置き場所", () => {
  const parsed = parseOud2(readFileSync(new URL("./fixtures/branch.oud2", import.meta.url), "utf8"), "branch.oud2")
  const trains = [...parsed.trains.Kudari, ...parsed.trains.Nobori], lines = [{ stations: parsed.stations }]
  const layout = tidLayout(lines, trains)
  assert.deepEqual(layout.pieces.map(piece => [piece.lo, piece.hi]), [[0, 2], [3, 7], [8, 9]])
  const cell = row => layout.cells.get(`0_${row}`)[0]
  const place = (no, sec, state = {}) => {
    const item = trains.find(value => value.trainNo === no)
    return placeTrain({ train: item, line: timelineOf(item), sec, state, lines, layout })
  }
  // 701 は織本に 7:15 着・7:16 発。2番線に停まる
  const stop = place("701", 7 * H + 15 * 60 + 10)
  assert.deepEqual([stop.x, stop.y, stop.moving], [cell(6).x, cell(6).tracks.find(track => track.name === "2").y, false])
  const run = place("701", 7 * H + 20 * 60)
  assert.ok(run.moving && run.x > cell(6).x && run.x < cell(7).x)
  // 731 は織本から支線へ: 支線側の織本（8）〜宮之橋（9）の間に置く
  const branch = place("731", 7 * H + 50 * 60)
  assert.ok(branch.x > cell(8).x && branch.x < cell(9).x && branch.y === cell(8).downY)
  assert.equal(place("701", 6 * H + 30 * 60), null)
  assert.equal(place("701", 7 * H + 20 * 60, { cancelled: true }), null)
  // 途中の駅を通過する列車: 織本（支線側の行もある）から久野山へ、通過駅を順にたどる
  const rapid = { ...trains.find(value => value.trainNo === "701") }
  rapid.stations = rapid.stations.map(row => (["磯名", "中町"].includes(row.name) ? { ...row, arrival: "", departure: "", single: "", isPass: true, stopType: "2" } : row))
  const passing = placeTrain({ train: rapid, line: timelineOf(rapid), sec: 7 * H + 7 * 60 + 30, state: {}, lines, layout })
  assert.ok(passing.x > cell(3).x && passing.x < cell(6).x)
  // 全列車・全時刻で、走っている列車は必ず図に出て、置き場所が図の中に収まる
  for (const item of trains) for (let sec = 6 * H; sec < 10 * H; sec += 37) {
    const spot = placeTrain({ train: item, line: timelineOf(item), sec, state: {}, lines, layout })
    const { phase } = positionOf(timelineOf(item), sec, {})
    if (phase === "run" || phase === "stop") assert.ok(spot, `${item.trainNo} ${sec}`)
    if (spot) assert.ok(Number.isFinite(spot.x + spot.y) && spot.x > 0 && spot.x < layout.width && spot.y > 0 && spot.y < layout.height, `${item.trainNo} ${sec}`)
  }
})
