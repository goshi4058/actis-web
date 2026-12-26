// 旅客案内に使わない駅（信号場・車庫など）の扱い
//
// OUD2 の駅には「信号場」「車庫」の区別がないので、駅名の終わりから推定し、
// 表示の設定で駅ごとに変えられるようにする。発車標だけで使う（スタフ・行路・運用・ダイヤグラムはそのまま）。
//
// 保存先: datasets/{datasetId}/boardSettings/stations（推定と違うものだけ）
//   hide: [駅名]  推定では旅客駅だが、案内に使わない
//   show: [駅名]  推定では信号場・車庫だが、案内に使う

// 終わりが一致するものだけ（「〇〇車庫前」「〇〇信号場前」のような旅客駅は当てはまらない）
const OPERATIONAL_NAME = /(信号場|信号所|車庫|車両基地|車両所|車両区|車両センター|車両管理所|総合車両所|検車区|検車場|検車支区|電車区|操車場|操車所|留置線|引上線|引上げ線|引き上げ線|入出庫線|出入庫線|[（(]信[）)])$/

const normalize = value => String(value ?? "").replace(/\s/g, "")
const listOf = value => (Array.isArray(value) ? value : Object.values(value || {})).map(String).filter(Boolean)

export function isOperationalName(name) {
  return OPERATIONAL_NAME.test(normalize(name))
}

export function stationSettingsOf(settings) {
  const saved = settings?.stations && typeof settings.stations === "object" ? settings.stations : {}
  return { hide: listOf(saved.hide), show: listOf(saved.show) }
}

/** 駅名のうち、案内に使わないもの（空白を除いた駅名の Set） */
export function hiddenStations(names, { hide = [], show = [] } = {}) {
  const hideSet = new Set(hide.map(normalize))
  const showSet = new Set(show.map(normalize))
  return new Set(names.map(normalize).filter(name => name && (hideSet.has(name) || (isOperationalName(name) && !showSet.has(name)))))
}

export const isHiddenStation = (hidden, name) => hidden.has(normalize(name))

/** 駅の「案内に使わない」を切り替える。推定どおりになるものは保存しない */
export function setStationHidden(value, name, hiddenNow) {
  const without = list => list.filter(item => normalize(item) !== normalize(name))
  const next = { hide: without(value.hide), show: without(value.show) }
  if (hiddenNow !== isOperationalName(name)) next[hiddenNow ? "hide" : "show"].push(name)
  return next
}

const isPassRow = row => row?.isPass === true || String(row?.stopType ?? "1") === "2"

/**
 * お客さまから見た列車。案内に使わない駅を除き、車庫などで始まる・終わる列車は
 * 最初と最後の旅客駅（停車する駅）で始発・終着になったものとして扱う。元の列車は書き換えない。
 */
export function passengerTrain(train, hidden) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  if (!hidden.size || !rows.some(row => isHiddenStation(hidden, row.name))) return train

  let stations = rows.filter(row => !isHiddenStation(hidden, row.name))
  const cutStart = isHiddenStation(hidden, rows[0].name)
  const cutEnd = isHiddenStation(hidden, rows[rows.length - 1].name)
  if (cutStart) {
    const first = stations.findIndex(row => !isPassRow(row))
    stations = first < 0 ? [] : stations.slice(first)
    if (stations.length) stations[0] = { ...stations[0], arrival: "" }
  }
  if (cutEnd) {
    while (stations.length && isPassRow(stations[stations.length - 1])) stations = stations.slice(0, -1)
    if (stations.length) stations[stations.length - 1] = { ...stations[stations.length - 1], departure: "", single: "" }
  }

  // stopGuide は行の番号（rawIndex）で引くので、行は残して「走らない」にする
  const from = cutStart ? Number(stations[0]?.rawIndex) : NaN
  const to = cutEnd ? Number(stations[stations.length - 1]?.rawIndex) : NaN
  const stopGuide = Array.isArray(train.stopGuide)
    ? train.stopGuide.map((item, index) => (isHiddenStation(hidden, item?.name) || index < from || index > to ? { ...item, stopType: "0", isPass: false } : item))
    : train.stopGuide

  const result = { ...train, stations, stopGuide }
  if (cutEnd) {
    result.destination = stations[stations.length - 1]?.name || ""
    if (result.finalDest) result.finalDest = result.destination
  }
  return result
}
