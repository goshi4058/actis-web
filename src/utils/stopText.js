// 停車駅の案内に使う駅の並びと、途中で分かれる列車の行先別の停車駅
import { passengerCouplings } from "../fleet/trainCars.js"
import { fillText } from "./boardText.js"

const normalize = value => String(value ?? "").replace(/\s/g, "")
const match = (station, name) => [station?.name, station?.shortName, station?.timeName, station?.EkimeiJikokuRyaku]
  .filter(Boolean).map(normalize).includes(normalize(name))

export const isStop = station => {
  if (!station || station.isPass === true) return false
  const type = String(station.stopType ?? "1")
  if (type === "0" || type === "2" || type === "3") return false
  return Boolean(station.arrival || station.departure || station.single)
}
const isRouteStation = station => {
  if (!station) return false
  const type = String(station.stopType ?? "1")
  return type !== "0" && type !== "3"
}
const nameOf = station => station.name || station.timeName || ""

/** その駅を出たあとに通る駅（通過駅も含む）。rowIndex は train.stations の中の位置 */
export function futureStops(t, n, rowIndex = -1) {
  const guide=Array.isArray(t?.stopGuide)?t.stopGuide:[]
  const route=Array.isArray(t?.stations)?t.stations:[]
  if(!guide.length)return []

  // 発車標で選択している駅を「列車の実際の駅順」から特定する。
  // stopGuide側の同名駅を単純にfindIndexすると、途中駅で案内の起点が
  // ずれる可能性があるため、まず列車のstationsを基準にする。
  // 分岐駅（同じ駅が2行ある）では、発車する行（rowIndex）を使う。
  let stationIndex=rowIndex>=0?rowIndex:route.findIndex(s=>match(s,n))
  let guideIndex=-1

  // stopGuide は OUD2 の行の順（rawIndex）なので、発車する行の rawIndex がそのまま位置になる
  const rawIndex=Number(route[stationIndex]?.rawIndex)
  if(stationIndex>=0&&Number.isInteger(rawIndex)&&match(guide[rawIndex],n)){
    guideIndex=rawIndex
  }else if(stationIndex>=0){
    // stopGuideとstationsが同じ駅順で対応している場合は、その位置を優先。
    if(stationIndex<guide.length && match(guide[stationIndex],n)){
      guideIndex=stationIndex
    }else{
      // 対応位置がずれるデータでは、現在駅より前の候補を除外して検索する。
      guideIndex=guide.findIndex((s,i)=>i>=stationIndex&&match(s,n))
    }
  }

  if(guideIndex<0){
    guideIndex=guide.findIndex(s=>match(s,n))
  }
  if(guideIndex<0)return []

  // 現在駅より前の駅は案内対象に絶対に含めない。
  let endIndex=-1
  for(let j=guide.length-1;j>guideIndex;j--){
    if(isRouteStation(guide[j])){endIndex=j;break}
  }
  if(endIndex<=guideIndex)return []

  // 走らない行（支線の別の区間など）を除き、分岐駅の2行（同じ駅名が続く）は1駅にまとめる
  const future=[]
  for(const item of guide.slice(guideIndex+1,endIndex+1)){
    if(!isRouteStation(item))continue
    const previous=future.length?future[future.length-1]:{name:n}
    if(match(previous,item.name)||match(item,previous.name)){
      if(future.length&&isStop(item)&&!isStop(previous))future[future.length-1]=item
      continue
    }
    future.push(item)
  }
  return future
}

// 停車駅の並びを短く書く。「〇〇までの各駅」「〇〇から先の各駅」は、続けて3駅以上止まるときだけ
function stopPhrase(stations, tpl, { toEnd = true } = {}) {
  const names = list => list.filter(isStop).map(nameOf).filter(Boolean)
  if (toEnd && stations.length > 3 && stations.every(isStop)) return "各駅"
  let head = 0
  while (head < stations.length && isStop(stations[head])) head++
  let tail = stations.length
  while (tail > 0 && isStop(stations[tail - 1])) tail--
  if (head >= 3 && (head < stations.length || !toEnd)) {
    return [`${nameOf(stations[head - 1])}までの各駅`, ...names(stations.slice(head))].join(tpl.separator)
  }
  if (toEnd && stations.length - tail >= 3 && tail > 0) {
    return [...names(stations.slice(0, tail)), `${nameOf(stations[tail])}から先の各駅`].join(tpl.separator)
  }
  return names(stations).join(tpl.separator)
}

const endOf = train => train.destination || train.stations?.[train.stations.length - 1]?.name || ""

/**
 * 途中で分かれる列車の停車駅。分かれないとき・分割先の列車がわからないときは ""
 *   停車駅は、長峰、雲谷、井口で百鳥行きと本郷行きを切り離し、百鳥行きは北尾羽、百鳥、本郷行きは参田町、本郷です
 * findRun({ trainNo, direction }) → 分割先の列車（終点まで通したもの）
 */
export function splitStopsText(train, rowIndex, tpl, findRun) {
  const text = legOf(train, rowIndex, futureStops(train, train.stations?.[rowIndex]?.name, rowIndex), tpl, findRun, new Set([train]))
  return text?.split ? fillText(tpl.splitStops, { 案内: text.text }) : ""
}

// 1本ぶんの案内。先でさらに分かれるときは、その先も同じ形で続ける
function legOf(train, rowIndex, future, tpl, findRun, seen) {
  if (!future.length) return null
  const from = train.stations?.[rowIndex]?.rawIndex
  const branches = passengerCouplings(train, from).filter(item => item.mode === "branch")
  // 同じ駅で分かれるものをまとめる。先に来る駅から
  const at = branches.length ? Math.min(...branches.map(item => Number(item.rawIndex))) : null
  const here = branches.filter(item => Number(item.rawIndex) === at)
  const label = [...new Set([endOf(train), ...branches.map(item => item.end)])].join("・")
  if (!here.length) return { label, text: stopPhrase(future, tpl), split: false }

  const station = here[0].station
  const index = future.findIndex(item => match(item, station))
  const ownRow = train.stations.findIndex(row => Number(row.rawIndex) === at)
  if (index < 0 || ownRow < 0) return null
  const legs = [legOf(train, ownRow, future.slice(index + 1), tpl, findRun, seen)]
  for (const item of here) {
    const partner = findRun(item)
    if (!partner || seen.has(partner)) return null
    legs.push(legOf(partner, 0, futureStops(partner, partner.stations?.[0]?.name, 0), tpl, findRun, new Set([...seen, partner])))
  }
  if (legs.some(leg => !leg || !leg.text)) return null
  // さらに分かれる列車は、どこまでがその列車の案内かわかるように最後に書く
  const ordered = [...legs.filter(leg => !leg.split), ...legs.filter(leg => leg.split)]
  const before = stopPhrase(future.slice(0, index), tpl, { toEnd: false })
  return {
    label,
    split: true,
    text: fillText(tpl.splitLegs, {
      停車駅: [before, station].filter(Boolean).join(tpl.separator),
      分割先: [...new Set(legs.map(leg => `${leg.label}行き`))].join("と"),
      行先別: ordered.map(leg => fillText(tpl.splitLeg, { 行先: `${leg.label}行き`, 停車駅: leg.text })).join(tpl.separator),
    }),
  }
}
