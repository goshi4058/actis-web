// TrACTIS: 運用・入換・番線の割り当てをまとめて決める手順
//
// 番線の割り当ては「入換を挟まない折返しは同じ線」に、入換は「番線」に依存するので、
//   1. 入換（留置線を使うかどうか）を番線なしで決める
//   2. 入換を挟まない折返しを同じ線にまとめて番線を割り当てる
//   3. 決まった番線で入換を作り直す（出る線・入る線を埋める）
// の順に進める。

import { autoAssign } from "./trackAssign.js"
import { inferOperations, rebuildShunts, turnPairs, nightTrains } from "./operations.js"

/**
 * ダイヤ1つ分の運用・番線・入換を自動で決める。
 * ops を渡せばその運用（列車のつながり）を使い、渡さなければ推測する。
 * manual / current を渡すと、手で決めた番線は動かさない。
 */
export function planDia({ model, dia, stations, ops = null, current = {}, manual = {}, keepShunts = false }) {
  let plannedOps = ops || inferOperations(model, dia)
  if (!keepShunts) plannedOps = rebuildShunts({ model, dia, ops: plannedOps, stations, assign: {} })
  const pairs = turnPairs(model, dia, plannedOps)
  const assign = autoAssign({ model, dia, stations, pairs, night: nightTrains(plannedOps), current, manual })
  if (!keepShunts) plannedOps = rebuildShunts({ model, dia, ops: plannedOps, stations, assign })
  return { ops: plannedOps, assign }
}

/**
 * 番線だけを割り当て直す（運用・入換はそのまま）
 */
export function reassignTracks({ model, dia, stations, ops, current = {}, manual = {} }) {
  return autoAssign({ model, dia, stations, pairs: turnPairs(model, dia, ops), night: nightTrains(ops), current, manual })
}
