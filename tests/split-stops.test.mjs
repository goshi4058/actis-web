import test from "node:test"
import assert from "node:assert/strict"
import { DEFAULT_TEMPLATES } from "../src/utils/boardText.js"
import { splitStopsText } from "../src/utils/stopText.js"

// 駅: "A" 停車、"(A)" 通過、"-" 走らない
const make = (trainNo, text, couplings = []) => {
  const guide = text.split(" ").map(item => {
    const pass = item.startsWith("(")
    return item === "-" ? { name: "x", stopType: "3" } : { name: item.replace(/[()]/g, ""), stopType: pass ? "2" : "1", isPass: pass, departure: "10:00" }
  })
  const stations = guide.map((row, rawIndex) => ({ ...row, rawIndex })).filter(row => row.stopType !== "3")
  return { trainNo, direction: "Kudari", stations, stopGuide: guide, destination: stations.at(-1).name, couplings }
}
const split = (rawIndex, station, partner) => ({ kind: "split", rawIndex, station, trainNo: partner.trainNo, direction: "Kudari", end: partner.destination, units: ["2"] })
const text = (train, row, partners) => splitStopsText(train, row, DEFAULT_TEMPLATES, item => partners.find(p => p.trainNo === item.trainNo))

test("切り離したあとの停車駅を行先別に出す", () => {
  const part = make("2", "- - - - - - C H (I) J")
  const host = make("1", "A B (K) C D E", [split(3, "C", part)])
  assert.equal(text(host, 0, [part]), "停車駅は、B、CでE行きとJ行きを切り離し、E行きはD、E、J行きはH、Jです")
  // 分かれる駅から先・相手がわからないときは、ふつうの案内のまま
  assert.equal(text(host, 3, [part]), "")
  assert.equal(text(host, 0, []), "")
})

test("3方向に分かれる・切り離した先でさらに分かれる", () => {
  const p2 = make("2", "- C F"), p3 = make("3", "- C G")
  assert.equal(text(make("1", "A C E", [split(1, "C", p2), split(1, "C", p3)]), 0, [p2, p3]),
    "停車駅は、CでE行きとF行きとG行きを切り離し、E行きはE、F行きはF、G行きはGです")
  const last = make("5", "- - - F Z"), middle = make("4", "- C - F Y", [split(3, "F", last)])
  assert.equal(text(make("1", "A C E", [split(1, "C", middle)]), 0, [middle, last]),
    "停車駅は、CでE行きとY・Z行きを切り離し、E行きはE、Y・Z行きはFでY行きとZ行きを切り離し、Y行きはY、Z行きはZです")
})
