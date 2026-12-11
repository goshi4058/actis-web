import StaffTable from "./StaffTable"
import { useNavigate } from "react-router-dom"
import { useStaffNightMode } from "./useStaffNightMode"
import { useDataSource } from "../../data/dataSource"
import "./StaffSheet.css"

function getOperationNumber(train) {
  if (!train) return ""

  const directValues = [
    train.unyo,
    train.operation,
    train.operationNo,
    train.operationNumber,
    train.unyoNo
  ]

  for (const value of directValues) {
    if (value === undefined || value === null) continue
    const text = String(value).trim()
    if (text && text !== "運用未設定") return text
  }

  const lines = Array.isArray(train.operationLines) ? train.operationLines : []
  for (const line of lines) {
    if (!line) continue

    const notes = Array.isArray(line.notes) ? line.notes : []
    for (const note of notes) {
      for (const value of [note?.unyo, note?.operation, note?.operationNo, note?.operationNumber]) {
        if (value === undefined || value === null) continue
        const text = String(value).trim()
        if (text) return text
      }
    }

    const match = String(line.value || "").match(/\$\/([^,]+)/)
    if (match?.[1]) return match[1].trim()
  }

  return ""
}

function formatRemark(remark) {
  if (!remark) return ""
  if (typeof remark === "string") return remark.trim()

  let label = String(remark.label || "").trim()
  if (label === "入区") label = "入庫"

  return [
    label,
    String(remark.time || "").trim(),
    String(remark.trackName || remark.track || remark.trackKey || "").trim()
  ].filter(Boolean).join(" ")
}

function getOperationRemarks(train, rosterItem) {
  const result = []
  const source = Array.isArray(train?.operationRemarks) ? train.operationRemarks : []

  for (const remark of source) {
    const text = formatRemark(remark)
    if (text) result.push(text)
  }

  return [...new Set(result)]
}

function formatType(train) {
  return train?.type || train?.typeShort || "—"
}

function getTypeColor(train) {
  const values = [
    train?.trainTypeColor,
    train?.JikokuhyouMojiColor,
    train?.jikokuhyouMojiColor,
    train?.trainType?.JikokuhyouMojiColor,
    train?.trainType?.jikokuhyouMojiColor,
    train?.typeInfo?.JikokuhyouMojiColor,
    train?.typeInfo?.jikokuhyouMojiColor
  ]

  for (const value of values) {
    const text = String(value ?? "").trim()

    if (/^#[0-9a-fA-F]{6}$/.test(text)) {
      return text
    }

    /* OUD2: 8桁 BGR (00BBGGRR) */
    if (/^[0-9a-fA-F]{8}$/.test(text)) {
      return "#" +
        text.slice(6, 8) +
        text.slice(4, 6) +
        text.slice(2, 4)
    }
  }

  return ""
}

// 種別色の上に載せる文字色（明るい色なら黒、暗い色なら白）
function readableTextColor(hex) {
  const match = /^#([0-9a-fA-F]{6})$/.exec(String(hex || ""))
  if (!match) return "#ffffff"
  const value = parseInt(match[1], 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.62 ? "#111417" : "#ffffff"
}

function StaffCard({
  train,
  rosterItem = null,
  stationRemarks = {},
  relationRemarks = {},
  handoverRemarks = {},
  nextTrainNoOverride = "",
  previousTrainNoOverride = "",
  nextTrainIdOverride = "",
  previousTrainIdOverride = "",
  rosterName = "",
  dutyOnly = false
}) {
  const navigate = useNavigate()
  const source = useDataSource()
  const [night, toggleNight] = useStaffNightMode()
  const stations = Array.isArray(train?.stations) ? train.stations : []

  const origin = train?.origin || stations[0]?.name || "—"
  const destination = train?.destination || train?.finalDest || stations.at(-1)?.name || "—"
  const operation = getOperationNumber(train)
  // ACTIS/OUD2の方向表記は Nobori=上り、Kudari=下り。
  // Firebaseの列車IDにもこの値をそのまま使用する。
  const directionKey = train?.direction === "Nobori"
    ? "Nobori"
    : train?.direction === "Kudari"
      ? "Kudari"
      : ""
  const direction = directionKey === "Kudari" ? "下り" : directionKey === "Nobori" ? "上り" : ""
  const operationRemarks = getOperationRemarks(train, rosterItem)
  // 増結車の運用（どこから・どこまで併結するか）
  const stationName = rawIndex => stations.find(station => Number(station?.rawIndex) === Number(rawIndex))?.name || ""
  const coupled = (Array.isArray(train?.coupledUnits) ? train.coupledUnits : []).map(unit => {
    const from = unit.fromIndex === null || unit.fromIndex === undefined ? "" : stationName(unit.fromIndex)
    const to = unit.toIndex === null || unit.toIndex === undefined ? "" : stationName(unit.toIndex)
    const range = from && to ? `${from}〜${to}` : from ? `${from}から` : to ? `${to}まで` : ""
    return range ? `${unit.unyo}（${range}）` : String(unit.unyo)
  })

  const sequence = train?.operationSequence !== undefined && train?.operationSequence !== null
    ? String(train.operationSequence)
    : ""

  const operationLength = train?.operationLength !== undefined && train?.operationLength !== null
    ? String(train.operationLength)
    : ""

  const previousTrain = previousTrainNoOverride || (train?.previousTrainNo ? String(train.previousTrainNo) : "")
  const nextTrain = nextTrainNoOverride || (train?.nextTrainNo ? String(train.nextTrainNo) : "")

  const jumpToTrain = (trainNo, trainIdOverride = "") => {
    if (!trainNo && !trainIdOverride) return

    const datasetId = String(train?.datasetId || "")
    const targetTrainNo = String(trainNo || "").trim()

    // 行路由来のtrainIdOverrideがあっても、上下方向は列車番号の奇偶規則を優先する。
    // Nobori=上り / Kudari=下り。
    if (datasetId && directionKey && targetTrainNo) {
      const currentNoMatch = String(train?.trainNo || "").match(/(\d+)/)
      const targetNoMatch = targetTrainNo.match(/(\d+)/)

      let targetDirection = directionKey

      if (currentNoMatch && targetNoMatch) {
        const currentNumber = Number(currentNoMatch[1])
        const targetNumber = Number(targetNoMatch[1])

        if (
          Number.isFinite(currentNumber) &&
          Number.isFinite(targetNumber) &&
          (currentNumber % 2) !== (targetNumber % 2)
        ) {
          targetDirection = directionKey === "Nobori" ? "Kudari" : "Nobori"
        }
      }

      const canonicalTrainId = `${datasetId}_${targetDirection}_${targetTrainNo}`
      // datasetクエリは付けない。列車IDだけで対象データセットと方向を特定する。
      navigate(source.to(`/staff/${encodeURIComponent(canonicalTrainId)}`))
      return
    }

    // dataset/directionを特定できない場合のみ、渡されたFirebase trainIdを使用する。
    if (trainIdOverride) {
      navigate(source.to(`/staff/${encodeURIComponent(trainIdOverride)}`))
      return
    }

    if (targetTrainNo) {
      // 共有ダイヤでは列車番号で探す（/staff/:trainId は列車番号でも見つけられる）
      navigate(source.isShared
        ? source.to(`/staff/${encodeURIComponent(targetTrainNo)}`)
        : `/staff/train/${encodeURIComponent(targetTrainNo)}`)
    }
  }

  const typeColor = getTypeColor(train) || "#4b5563"
  const typeText = readableTextColor(typeColor)
  const dutyStart = String(rosterItem?.startDutyStation || "").trim()
  const dutyEnd = String(rosterItem?.endDutyStation || "").trim()
  const dutySection = dutyOnly
    ? `${stations[0]?.name || dutyStart || origin} 〜 ${stations.at(-1)?.name || dutyEnd || destination}`
    : rosterItem
      ? `${dutyStart || origin} 〜 ${dutyEnd || destination}`
      : `${origin} 〜 ${destination}`

  return (
    <article
      className={`sf-sheet ${night ? "is-night" : ""}`.trim()}
      style={{ "--sf-kind": typeColor, "--sf-kind-text": typeText }}
    >
      <header className="sf-head">
        <div className="sf-kind">
          <span>{formatType(train)}</span>
        </div>

        <div className="sf-no">
          <span className="sf-label">列車番号</span>
          <b>{train?.trainNo || "—"}</b>
          <small>
            {direction && <>{direction}　</>}
            <strong>{destination}</strong> 行
          </small>
        </div>

        <dl className="sf-meta">
          <dt>運用</dt>
          <dd>{operation || "—"}</dd>
          {coupled.length > 0 && (
            <>
              <dt>併結</dt>
              <dd>{coupled.join("、")}</dd>
            </>
          )}
          <dt>順序</dt>
          <dd>{sequence ? (operationLength ? `${sequence} / ${operationLength}` : sequence) : "—"}</dd>
          {rosterName && (
            <>
              <dt>行路</dt>
              <dd>{rosterName}</dd>
            </>
          )}
        </dl>
      </header>

      <div className="sf-route">
        {dutyOnly && <span className="sf-route-label">乗務</span>}
        <b>{dutyOnly ? stations[0]?.name || origin : origin}</b>
        <span className="sf-arrow" aria-hidden="true" />
        <b>{dutyOnly ? stations.at(-1)?.name || destination : destination}</b>
        {dutyOnly && (
          <span className="sf-route-sub">列車 {origin}→{destination}</span>
        )}
        <button
          type="button"
          className="sf-mode"
          onClick={toggleNight}
          aria-pressed={night}
          title="表示の明るさを切り替え"
        >
          {night ? "昼" : "夜間"}
        </button>
      </div>

      <StaffTable stations={stations} stationRemarks={stationRemarks} relationRemarks={relationRemarks} handoverRemarks={handoverRemarks} />

      <section className="sf-notes">
        <h3>特記事項</h3>
        {operationRemarks.length > 0 ? (
          <ul>
            {operationRemarks.map((remark, index) => (
              <li key={index}>{remark}</li>
            ))}
          </ul>
        ) : (
          <p>なし</p>
        )}
      </section>

      <footer className="sf-foot">
        <div>
          <span>前列車</span>
          {previousTrain ? (
            <button
              type="button"
              className="sf-foot-link"
              onClick={() => jumpToTrain(previousTrain, previousTrainIdOverride)}
              title={`${previousTrain}列車のスタフを表示`}
            >
              {previousTrain}
            </button>
          ) : (
            <b>—</b>
          )}
        </div>
        <div>
          <span>{dutyOnly || rosterItem ? "乗務区間" : "運転区間"}</span>
          <b className="sf-foot-text">{dutySection}</b>
        </div>
        <div>
          <span>次列車</span>
          {nextTrain ? (
            <button
              type="button"
              className="sf-foot-link"
              onClick={() => jumpToTrain(nextTrain, nextTrainIdOverride)}
              title={`${nextTrain}列車のスタフを表示`}
            >
              {nextTrain}
            </button>
          ) : (
            <b>—</b>
          )}
        </div>
      </footer>
    </article>
  )
}

export default StaffCard
