// 列車の保存形式（短い形 ⇔ 画面で使う形）と、列車のID
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { dropUnused, isPacked, packTrain, unpackTrain, unpackTrains } from "../src/data/trainCodec.js"
import { isValidKey, parseTrainId, trainIdOf, trainNoKey } from "../src/utils/trainId.js"

const parsed = parseOud2(readFileSync(new URL("./fixtures/branch.oud2", import.meta.url), "utf-8"), "branch.oud2")
const all = [...parsed.trains.Kudari, ...parsed.trains.Nobori]
const LINE = "d_line"

// Firebase に置いて読み直したときの形（null・空の配列・空のオブジェクトは消える）
function firebase(value) {
  if (value === null || value === undefined) return undefined
  if (typeof value !== "object") return value
  if (Array.isArray(value)) {
    const list = value.map(firebase)
    return list.some(item => item !== undefined) ? list : undefined
  }
  const entries = Object.entries(value).map(([key, item]) => [key, firebase(item)]).filter(([, item]) => item !== undefined)
  return entries.length ? Object.fromEntries(entries) : undefined
}
const plain = train => { const { nextTrain, previousTrain, ...rest } = train; return JSON.parse(JSON.stringify(rest)) }  
const lines = { [LINE]: firebase({ stations: parsed.stations }) }
// 停車駅の案内は、駅名と停車・通過だけが使われる（時刻は stations の方を見る）
const guideOf = train => (train.stopGuide || []).map(item => [item.name, item.timeName || "", item.stopType, item.isPass])
const compare = (actual, expected, label) => {
  const strip = train => { const { stopGuide, ...rest } = train; return firebase(rest) }  
  assert.deepEqual(strip(actual), strip(expected), label)
  assert.deepEqual(guideOf(actual), guideOf(expected), label)
}

test("短い形にして保存し、読み直すと元に戻る（全列車）", () => {
  let before = 0
  let after = 0
  for (const source of all) {
    const train = plain(source)
    const packed = firebase(packTrain(train, LINE, parsed.stations))
    assert.ok(isPacked(packed), train.trainNo)
    assert.ok(!("stations" in packed) && !("stopGuide" in packed) && !("rawTimes" in packed) && !("timeRaw" in packed))
    compare(unpackTrain(packed, lines), dropUnused(train), train.trainNo)
    before += JSON.stringify(train).length
    after += JSON.stringify(packed).length
  }
  assert.ok(after < before / 3, `${before} → ${after}`)
})

test("復元できない項目（番線の変更・留置線・記事など）は別に持って戻す", () => {
  const train = plain(all[0])
  Object.assign(train.stations[0], { track: "変えた番線", isStabling: true, operationRemarks: [{ rawIndex: 3, text: "増結" }] })
  Object.assign(train.stations[1], { trackIdx: "", track: "", isStabling: false, single: "700" })
  const packed = firebase(packTrain(train, LINE, parsed.stations))
  assert.ok(isPacked(packed))
  compare(unpackTrain(packed, lines), dropUnused(train), "手を入れた列車")
})

test("短い形にできない列車は、そのまま保存する", () => {
  const train = plain(all[0])
  assert.ok(!isPacked(packTrain({ ...train, stations: [] }, LINE, parsed.stations)))
  assert.ok(!isPacked(packTrain(train, LINE, [])))
  assert.ok(!isPacked(packTrain({ ...train, stations: train.stations.map(row => ({ ...row, trackIdx: "1,2" })) }, LINE, parsed.stations)))
})

test("前の形の列車はそのまま、混ざっていても読める。路線がなくても落ちない", () => {
  const old = plain(all[0])
  const packed = firebase(packTrain(plain(all[1]), LINE, parsed.stations))
  const read = unpackTrains({ a: old, b: packed }, lines)
  assert.equal(read.a, old)
  assert.equal(read.b.stations[0].name, all[1].stations[0].name)
  const error = console.error
  console.error = () => {}
  try { assert.deepEqual(unpackTrain(packed, {}).stations, []) } finally { console.error = error }
  assert.equal(unpackTrains(null, lines), null)
})

test("列車のIDは、番号に使えない記号があっても Firebase のキーにできる", () => {
  for (const no of ["1701.5", "A#1", "17/03", "1[臨]", "$1"]) assert.ok(isValidKey(trainIdOf("dataset_1_2", "Kudari", no)), no)
  assert.equal(trainIdOf("dataset_1_2", "Kudari", "101"), "dataset_1_2_Kudari_101")
  assert.equal(trainNoKey(" 101 "), "101")
  assert.deepEqual(parseTrainId("dataset_1_2_Nobori_17／03"), { datasetId: "dataset_1_2", direction: "Nobori", numberKey: "17／03" })
  assert.equal(parseTrainId("1701"), null)
  assert.ok(!isValidKey("1701.5"))
})
