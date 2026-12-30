import StaffTable from "./StaffTable"
import { useNavigate } from "react-router-dom"
import { useStaffNightMode } from "./useStaffNightMode"
import { Fragment, useMemo, useState } from "react"
import { useDataSource } from "../../data/dataSource"
import { useDataset } from "../../context/DatasetContext"
import { noteKey, staffSettingsOf, trainNotesOf } from "../../utils/staffText"
import { saveDatasetField } from "../../utils/displaySettings"
import { datasetSiblings } from "../shell/navConfig"
import { useFleet } from "../../fleet/useFleet"
import { formationList, opKey } from "../../fleet/fleetModel"
import { carsLookup, carsPlan, couplingsOf } from "../../fleet/trainCars"
import { useBizFont } from "../../utils/bizFont"
import { trainIdOf } from "../../utils/trainId"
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
  rosterId = "",
  nextRosterIndex = -1,
  previousRosterIndex = -1,
  dutyOnly = false
}) {
  useBizFont()
  const navigate = useNavigate()
  const source = useDataSource()

  // スタフの文面の設定と、この列車に自分で入れた記事・特記事項（ダイヤごと）
  const { datasets, selectedDataset, patchDataset } = useDataset()
  const dataset = (datasets || []).find(item => String(item.id) === String(train?.datasetId)) || selectedDataset || null
  const staffSettings = staffSettingsOf(dataset)
  const savedNotes = trainNotesOf(dataset, train)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const notes = editing && draft ? draft : savedNotes
  const canEdit = !source.isShared && Boolean(dataset?.id) && Boolean(train)

  // 運用に割り当てた編成（編成表）。形式と両数を見出しに出す。共有ダイヤでは編成表を読めないので出さない
  const siblings = useMemo(() => datasetSiblings(datasets, dataset), [datasets, dataset])
  const fleetState = useFleet(source.isShared ? null : dataset, siblings)

  const startEdit = () => {
    setDraft({ note: savedNotes.note, stations: { ...savedNotes.stations } })
    setSaveError("")
    setEditing(true)
  }
  const saveNotes = async () => {
    setSaving(true)
    setSaveError("")
    try {
      const stationsNote = Object.fromEntries(Object.entries(draft.stations).map(([key, value]) => [key, String(value || "").trim()]).filter(([, value]) => value))
      const note = String(draft.note || "").trim()
      const value = note || Object.keys(stationsNote).length ? { note, stations: stationsNote } : null
      const field = `staffNotes/${noteKey(train?.id || train?.trainNo || "")}`
      await saveDatasetField([dataset], field, value)
      patchDataset?.([dataset.id], field, value)
      setEditing(false)
    } catch (error) {
      setSaveError(`保存できませんでした：${error.message}`)
    } finally {
      setSaving(false)
    }
  }
  const [night, toggleNight] = useStaffNightMode()
  const stations = Array.isArray(train?.stations) ? train.stations : []

  const origin = train?.origin || stations[0]?.name || "—"
  const destination = train?.destination || train?.finalDest || stations.at(-1)?.name || "—"
  const operation = getOperationNumber(train)
  const { fleet, assign } = fleetState
  const opCars = source.isShared ? dataset?.opCars : fleetState.opCars
  const vehicle = useMemo(() => {
    if (!operation || operation === "運用未設定") return null
    const key = opKey(operation)
    const formation = formationList(fleet).find(item => item.id === assign?.[key]) || null
    // 増結・解結があれば「4両 → 織本から 8両」のように変わり方を出す。共有ダイヤは運用の両数だけがわかる
    const plan = carsPlan(train, carsLookup({ fleet, assign, opCars }))
    const known = plan.some(item => item.cars)
    if (!formation && !known) return null
    return { series: formation?.series?.name || "", plan: known ? plan : [] }
  }, [operation, train, fleet, assign, opCars])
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

  // 分割・併合の相手の列車。先にある「前列車・次列車」がない側は、相手の列車でつなぐ
  const partnerId = item => trainIdOf(String(train?.datasetId || ""), item.direction, item.trainNo)
  const openPartner = item => navigate(source.to(`/staff/${encodeURIComponent(partnerId(item))}`))
  const partners = [
    ...(train?.splitsTrain ? [{ ...train.splitsTrain, text: `${train.splitsTrain.station}で分割（${train.splitsTrain.origin}から）` }] : []),
    ...couplingsOf(train).map(item => ({
      ...item,
      text: item.kind === "split" ? `${item.station}で分割（${item.end}行き）` : `${item.station}で併合（${item.end}から）`,
    })),
    ...(train?.joinsTrain ? [{ ...train.joinsTrain, text: `${train.joinsTrain.station}で併合（${train.joinsTrain.destination}行き）` }] : []),
  ]

  const sequence = train?.operationSequence !== undefined && train?.operationSequence !== null
    ? String(train.operationSequence)
    : ""

  const operationLength = train?.operationLength !== undefined && train?.operationLength !== null
    ? String(train.operationLength)
    : ""

  // 行路のスタフでは、行路の中の前後の列車だけ（行路の最初・最後は「—」。運用の前後には移らない）
  const previousTrain = rosterId
    ? previousTrainNoOverride
    : previousTrainNoOverride || (train?.previousTrainNo ? String(train.previousTrainNo) : "")
  const nextTrain = rosterId
    ? nextTrainNoOverride
    : nextTrainNoOverride || (train?.nextTrainNo ? String(train.nextTrainNo) : "")

  const jumpToTrain = (trainNo, trainIdOverride = "", rosterIndex = -1) => {
    if (!trainNo && !trainIdOverride) return

    // 行路のスタフから開いているときは、行路の中の前後の列車へ（行路のまま）移る。
    // 行路に入っている列車IDをそのまま使い、何番目の項目かも渡す。
    // （古い行路で列車IDがないときは列車番号で開く）
    if (rosterId) {
      const number = encodeURIComponent(String(trainNo || "").trim())
      const path = trainIdOverride
        ? `/staff/${encodeURIComponent(trainIdOverride)}`
        : source.isShared ? `/staff/${number}` : `/staff/train/${number}`
      const params = new URLSearchParams()
      if (!source.isShared && train?.datasetId) params.set("dataset", String(train.datasetId))
      params.set("rosterId", String(rosterId))
      if (rosterIndex >= 0) params.set("item", String(rosterIndex))
      navigate(`${source.isShared ? source.to(path) : path}?${params.toString()}`)
      return
    }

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

      const canonicalTrainId = trainIdOf(datasetId, targetDirection, targetTrainNo)
      // 奇数・偶数で上り・下りを分けていないダイヤもあるので、その向きになければ反対の向きも探す（anydir）
      navigate(source.to(`/staff/${encodeURIComponent(canonicalTrainId)}?anydir=1`))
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
      <header className={`sf-head${vehicle ? " has-car" : ""}`}>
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

        {vehicle && (
          <div className="sf-car">
            <span className="sf-label">車両</span>
            {vehicle.series && <b>{vehicle.series}</b>}
            {vehicle.plan.map((item, index) => (
              <strong key={index} className={vehicle.plan.length > 1 ? "is-part" : undefined}>
                {index > 0 && <small>{item.from}から </small>}
                {item.cars ? `${item.cars}両` : "両数未定"}
              </strong>
            ))}
          </div>
        )}

        <dl className="sf-meta">
          <dt>運用</dt>
          <dd>{operation || "—"}</dd>
          {coupled.length > 0 && (
            <>
              <dt>併結</dt>
              <dd>{coupled.join("、")}</dd>
            </>
          )}
          {partners.map((item, index) => (
            <Fragment key={`${item.trainNo}-${index}`}>
              <dt>{index === 0 ? "分割・併合" : ""}</dt>
              <dd>
                {rosterId ? <b>{item.trainNo}</b> : (
                  <button type="button" className="sf-partner" onClick={() => openPartner(item)} title={`${item.trainNo}列車のスタフを表示`}>{item.trainNo}</button>
                )}
                <small> {item.text}</small>
              </dd>
            </Fragment>
          ))}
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

      <StaffTable
        stations={stations}
        stationRemarks={stationRemarks}
        relationRemarks={relationRemarks}
        handoverRemarks={handoverRemarks}
        settings={staffSettings}
        customRemarks={notes.stations}
        editing={editing}
        onRemarkChange={(key, value) => setDraft(current => ({ ...current, stations: { ...current.stations, [key]: value } }))}
      />

      <section className="sf-notes">
        <div className="sf-notes-head">
          <h3>特記事項</h3>
          {canEdit && !editing && (
            <button type="button" className="sf-edit" onClick={startEdit} title="この列車の記事・特記事項を書き足す">編集</button>
          )}
        </div>
        {(() => {
          const items = [
            ...operationRemarks,
            ...String(staffSettings.commonNote || "").split("\n").map(line => line.trim()).filter(Boolean),
            ...(editing ? [] : String(notes.note || "").split("\n").map(line => line.trim()).filter(Boolean)),
          ]
          return items.length > 0 ? (
            <ul>
              {items.map((remark, index) => (
                <li key={index}>{remark}</li>
              ))}
            </ul>
          ) : !editing ? (
            <p>なし</p>
          ) : null
        })()}
        {editing && (
          <div className="sf-edit-box">
            <textarea
              value={draft?.note || ""}
              onChange={event => setDraft(current => ({ ...current, note: event.target.value }))}
              rows={3}
              placeholder="この列車の特記事項（1行ごとに1項目）"
              aria-label="この列車の特記事項"
            />
            <p className="sf-edit-hint">駅の行の「記事を追加」には、その駅の記事を書けます。この列車だけに出ます。</p>
            {saveError && <p className="sf-edit-error">{saveError}</p>}
            <div className="sf-edit-actions">
              <button type="button" onClick={() => setEditing(false)} disabled={saving}>やめる</button>
              <button type="button" className="is-primary" onClick={saveNotes} disabled={saving}>{saving ? "保存中…" : "保存"}</button>
            </div>
          </div>
        )}
      </section>

      <footer className="sf-foot">
        <div>
          <span>前列車</span>
          {previousTrain ? (
            <button
              type="button"
              className="sf-foot-link"
              onClick={() => jumpToTrain(previousTrain, previousTrainIdOverride, previousRosterIndex)}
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
              onClick={() => jumpToTrain(nextTrain, nextTrainIdOverride, nextRosterIndex)}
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
