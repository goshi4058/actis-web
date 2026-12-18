import { STAFF_DEFAULTS, fillStaffText, noteKey } from "../../utils/staffText"
function getTrackDisplay(station) {
  // パーサーが OUD2 の当該駅の TrackRyakusyou から解決した値を最優先で使用。
  const resolved = String(station?.track ?? "").trim()
  if (resolved) return resolved

  // 古い保存データ向け。固定の番線一覧や1始まり/0始まりの決め打ちはしない。
  const raw = String(station?.trackIdx ?? station?.trackKey ?? "").trim()
  const tracks = Array.isArray(station?.tracks) ? station.tracks : []
  if (!raw || !tracks.length) return ""

  // trackIdx が駅自身の TrackRyakusyou 配列の添字として保存されている場合のみ参照。
  const index = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (Number.isInteger(index) && index >= 0 && index < tracks.length) {
    const value = String(tracks[index] ?? "").trim()
    if (value) return value
  }

  // すでに TrackRyakusyou の値そのものが保存されている場合。
  const exact = tracks.find((value) => String(value ?? "").trim() === raw)
  return exact !== undefined ? String(exact).trim() : ""
}

function parseTime(value) {
  if (value === undefined || value === null || value === "") return null

  const digits = String(value).trim().replace(/:/g, "")
  if (!/^\d+$/.test(digits)) return null

  const parts = digits.length <= 4
    ? { hour: digits.slice(0, -2) || "0", minute: digits.slice(-2), second: "00" }
    : { hour: digits.slice(0, -4) || "0", minute: digits.slice(-4, -2), second: digits.slice(-2) }

  const hour = Number(parts.hour)
  // ダイヤの1日は 4:00 で切り替える（0:00〜3:59 は前日の続き）
  const dayHour = hour < 4 ? hour + 24 : hour
  return {
    ...parts,
    hour: String(hour),
    seconds: dayHour * 3600 + Number(parts.minute) * 60 + Number(parts.second)
  }
}

// 時は変わったときだけ、分は大きく、秒は右上に小さく（0秒も 00 と書く）
function renderTime(time, context, className = "") {
  if (!time) return null
  const showHour = context.lastHour !== time.hour
  context.lastHour = time.hour

  return (
    <span className={`sf-time ${className}`.trim()} aria-label={`${time.hour}:${time.minute}:${time.second}`}>
      <span className="sf-time-h">{showHour ? time.hour : ""}</span>
      <span className="sf-time-m">{time.minute}</span>
      <span className="sf-time-s">{time.second}</span>
    </span>
  )
}

function formatRunTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return ""
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${minutes}′${rest ? `${String(rest).padStart(2, "0")}″` : ""}`
}

function resolveTrackRyakusyou(station, trackValue) {
  const raw = String(trackValue ?? "").trim()
  if (!raw) return ""

  const tracks = Array.isArray(station?.tracks)
    ? station.tracks
    : []

  if (!tracks.length) return ""

  /*
   * この駅自身の TrackRyakusyou 配列を参照する。
   * TrackRyakusyou の件数・値はデータごと、駅ごとに異なるため
   * 固定の番線マップは使用しない。
   */
  const numeric = /^-?\d+$/.test(raw)
    ? Number(raw)
    : NaN

  if (Number.isInteger(numeric)) {
    if (
      numeric >= 0 &&
      numeric < tracks.length &&
      tracks[numeric] !== undefined &&
      String(tracks[numeric]).trim() !== ""
    ) {
      return String(tracks[numeric]).trim()
    }

    // 1始まりのデータにも対応。
    const oneBased = numeric - 1
    if (
      oneBased >= 0 &&
      oneBased < tracks.length &&
      tracks[oneBased] !== undefined &&
      String(tracks[oneBased]).trim() !== ""
    ) {
      return String(tracks[oneBased]).trim()
    }
  }

  const exact = tracks.find(
    (value) => String(value ?? "").trim() === raw
  )

  return exact !== undefined
    ? String(exact).trim()
    : ""
}

// 記事は「見出し語 ＋ 中身」の札にする（例: 出庫 6:38 1番）
function operationTag(remark, station) {
  if (!remark) return null
  if (typeof remark === "string") {
    const text = remark.trim()
    return text ? { label: "", body: text } : null
  }

  let label = String(remark.label || "").trim()
  if (label === "入区") label = "入庫"

  const time = String(remark.time || "").trim()
  const rawTrack = remark.trackName || remark.track || remark.trackKey || ""
  const track = resolveTrackRyakusyou(station, rawTrack)
  const body = [time, track ? `${track}番` : ""].filter(Boolean).join(" ")

  if (!label && !body) return null
  return { label, body }
}

function crewChangeText(station, stationRemarks = {}) {
  const stationName = String(station?.name || "").trim()
  const stationShortName = String(station?.shortName || "").trim()
  const text = String(
    stationRemarks?.[stationName] || stationRemarks?.[stationShortName] || ""
  ).trim()
  if (!text) return ""
  // 「乗務員交代（3行路へ）」→「交代　3行路」
  return text
    .split(" / ")
    .map((part) => {
      const match = part.match(/乗務員交代（(.+)へ）/)
      if (match) return match[1]
      // 運用スタフの「交代　1行路→3行路」など
      return part.replace(/^(乗務員)?交代[\s　]*/, "").trim()
    })
    .filter(Boolean)
    .join("　") || " "
}

function relationTag(relation, settings = STAFF_DEFAULTS) {
  const labels = settings.labels || STAFF_DEFAULTS.labels
  const label = relation.kind === "connection"
    ? labels.connection
    : relation.kind === "wait-pass"
      ? labels.waitPass
      : labels.wait
  const template = typeof settings.body === "string" ? settings.body : STAFF_DEFAULTS.body
  // {札} を本文に入れたときは、札を別に出さない
  const usesLabel = template.includes("{札}")
  const body = fillStaffText(template, {
    列車番号: relation.trainNo || "—",
    種別: relation.trainType || "",
    行先: relation.destination || "",
    札: label,
  })

  return {
    label: usesLabel ? "" : label,
    body: body || relation.trainNo || "—",
    type: settings.showType === false ? "" : relation.trainType || "",
    color: relation.trainTypeColor || "",
    warn: relation.kind !== "connection"
  }
}

function getTags(station, relationRemarks = {}, handoverRemarks = {}, settings = STAFF_DEFAULTS, customRemarks = {}) {
  const tags = []
  const seen = new Set()
  const add = (tag) => {
    if (!tag) return
    const key = `${tag.label}|${tag.body}`
    if (seen.has(key)) return
    seen.add(key)
    tags.push(tag)
  }

  const operationRemarks = Array.isArray(station?.operationRemarks) ? station.operationRemarks : []
  for (const remark of operationRemarks) add(operationTag(remark, station))

  const stationName = String(station?.name || "").trim()
  const relations = Array.isArray(relationRemarks?.[stationName]) ? relationRemarks[stationName] : []
  for (const relation of relations) add(relationTag(relation, settings))

  // 行路ごとのスタフの交代（「交代　3行路へ」「交代　1行路」）
  const stationShortName = String(station?.shortName || "").trim()
  const handovers = handoverRemarks?.[stationName] || (stationShortName ? handoverRemarks?.[stationShortName] : null) || []
  for (const handover of Array.isArray(handovers) ? handovers : []) add(handover)

  const manualRemark = String(station?.remarks || "").trim()
  if (manualRemark) add({ label: "", body: manualRemark })

  // 自分で入れた記事（スタフの「編集」から）
  const custom = String(customRemarks?.[noteKey(stationName)] || "").trim()
  if (custom) add({ label: "", body: custom, custom: true })

  return tags
}

function Tag({ tag }) {
  return (
    <span className={`sf-tag ${tag.warn ? "is-warn" : ""} ${tag.custom ? "is-custom" : ""}`.trim()}>
      {tag.label && <b>{tag.label}</b>}
      {tag.type && (
        <span className="sf-tag-type" style={tag.color ? { color: tag.color } : undefined}>
          {tag.type}
        </span>
      )}
      {tag.body && <span>{tag.body}</span>}
    </span>
  )
}

function StaffTable({ stations = [], stationRemarks = {}, relationRemarks = {}, handoverRemarks = {}, settings = STAFF_DEFAULTS, customRemarks = {}, editing = false, onRemarkChange = null }) {
  const context = { lastHour: null }
  let previousLeave = null

  return (
    <div className="sf-table-wrap">
      <table className="sf-table">
        <thead>
          <tr>
            <th className="sf-col-st">駅名</th>
            <th>着</th>
            <th>発</th>
            <th>番線</th>
            <th className="sf-col-run">時分</th>
            <th className="sf-col-note">記事</th>
          </tr>
        </thead>

        <tbody>
          {stations.map((station, index) => {
            const arrival = parseTime(station?.arrival || station?.arr || "")
            const departure = parseTime(station?.departure || station?.dep || "")
            const isPass = station?.isPass === true
            const track = getTrackDisplay(station)
            const tags = getTags(station, relationRemarks, handoverRemarks, settings, editing ? {} : customRemarks)
            const remarkKey = noteKey(station?.name || "")
            const change = crewChangeText(station, stationRemarks)
            const isFirst = index === 0

            const reach = arrival || departure
            const runTime = previousLeave && reach ? formatRunTime(reach.seconds - previousLeave.seconds) : ""
            previousLeave = departure || arrival || previousLeave

            const rowClass = [
              index % 2 ? "is-alt" : "",
              isPass ? "is-pass" : "",
              change ? "has-change" : ""
            ].filter(Boolean).join(" ")

            const arrivalCell = isFirst
              ? null
              : isPass
                ? <span className="sf-pass-mark">レ</span>
                : renderTime(arrival, context)

            const departureCell = isPass
              ? renderTime(departure, context, "is-pass")
              : renderTime(departure, context)

            return [
              <tr key={`row-${index}`} className={rowClass}>
                <td className="sf-col-st sf-station">{station?.name || ""}</td>
                <td className="sf-col-time">{arrivalCell}</td>
                <td className="sf-col-time">{departureCell}</td>
                <td className="sf-col-track">{track}</td>
                <td className="sf-col-run">{runTime}</td>
                <td className="sf-col-note">
                  {tags.map((tag, tagIndex) => <Tag key={tagIndex} tag={tag} />)}
                  {editing && !isPass && (
                    <input
                      className="sf-remark-input"
                      value={customRemarks?.[remarkKey] || ""}
                      placeholder="記事を追加"
                      onChange={event => onRemarkChange?.(remarkKey, event.target.value)}
                      aria-label={`${station?.name || ""}の記事`}
                    />
                  )}
                </td>
              </tr>,
              tags.length > 0 && (
                <tr key={`note-${index}`} className={`sf-note-row ${index % 2 ? "is-alt" : ""}`.trim()}>
                  <td colSpan={4}>
                    {tags.map((tag, tagIndex) => <Tag key={tagIndex} tag={tag} />)}
                  </td>
                </tr>
              ),
              change && (
                <tr key={`change-${index}`} className="sf-change-row">
                  <td colSpan={6}>
                    <div className="sf-change">交代{change.trim() ? `　${change}` : ""}</div>
                  </td>
                </tr>
              )
            ]
          })}
        </tbody>
      </table>
    </div>
  )
}

export default StaffTable
