// TrACTIS の手順で共通に使う部品（ダイヤの切り替え・時刻表の形の表・線のふさがりの図）

import { useMemo } from "react"
import { pointAt, clock } from "../../../tractis/trainModel.js"
import { TRACK_KIND } from "../../../tractis/trackProposal.js"

export const HOUR_RANGES = [
  { key: "all", label: "全日", from: -Infinity, to: Infinity },
  { key: "m", label: "〜9時", from: -Infinity, to: 9 },
  { key: "d1", label: "9〜12時", from: 9, to: 12 },
  { key: "d2", label: "12〜16時", from: 12, to: 16 },
  { key: "e", label: "16〜20時", from: 16, to: 20 },
  { key: "n", label: "20時〜", from: 20, to: Infinity },
]

export function filterTrains(trains, { dir, hour = "all", type = "all" }) {
  const range = HOUR_RANGES.find(item => item.key === hour) || HOUR_RANGES[0]
  return trains.filter(train => {
    if (dir !== undefined && train.dir !== dir) return false
    if (type !== "all" && String(train.typeIndex) !== String(type)) return false
    const hourOf = train.start / 3600
    return hourOf >= range.from && hourOf < range.to
  })
}

export function DiaTabs({ diagrams, value, onChange }) {
  if (!diagrams || diagrams.length < 2) return null
  return (
    <div className="tr-tabs" role="tablist" aria-label="ダイヤ">
      {diagrams.map(diagram => (
        <button type="button" role="tab" aria-selected={value === diagram.index} key={diagram.index} className={value === diagram.index ? "on" : ""} onClick={() => onChange(diagram.index)}>{diagram.name}</button>
      ))}
    </div>
  )
}

export function Seg({ options, value, onChange, label }) {
  return (
    <div className="tr-seg tr-seg-inline" role="group" aria-label={label}>
      {options.map(option => (
        <button type="button" key={option.value} className={value === option.value ? "on" : ""} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  )
}

export function GridFilters({ diagrams, dia, setDia, dir, setDir, hour, setHour, type, setType, types, children }) {
  return (
    <div className="tr-filters">
      <DiaTabs diagrams={diagrams} value={dia} onChange={setDia} />
      <Seg label="方向" options={[{ value: 0, label: "下り" }, { value: 1, label: "上り" }]} value={dir} onChange={setDir} />
      <select className="tr-input tr-select-sm" value={hour} onChange={event => setHour(event.target.value)} aria-label="時間帯">
        {HOUR_RANGES.map(range => <option key={range.key} value={range.key}>{range.label}</option>)}
      </select>
      {types && setType && (
        <select className="tr-input tr-select-sm" value={type} onChange={event => setType(event.target.value)} aria-label="種別">
          <option value="all">すべての種別</option>
          {types.map(item => <option key={item.index} value={String(item.index)}>{item.name}</option>)}
        </select>
      )}
      <span className="tr-spacer" />
      {children}
    </div>
  )
}

/**
 * 時刻表の形の表（行＝駅、列＝列車）。
 * renderCell(train, point) → { content, className, title, selectable }
 */
export function TimetableGrid({ trains, stations, dir, selected, onSelect, renderCell, empty = "この条件の列車はありません。" }) {
  const order = useMemo(() => {
    const list = stations.map(station => station.index)
    return dir === 1 ? list.reverse() : list
  }, [stations, dir])
  if (!trains.length) return <p className="tr-sub tr-grid-empty">{empty}</p>
  return (
    <div className="tr-grid-wrap">
      <table className="tr-grid">
        <thead>
          <tr>
            <th className="tr-grid-st" scope="col">駅</th>
            {trains.map(train => (
              <th key={train.key} scope="col" title={train.label}>
                <span className="tr-grid-type" style={train.color && train.color !== "#000000" ? { color: train.color } : undefined}>{train.typeShort || train.type || "　"}</span>
                <b>{train.trainNo || "—"}</b>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {order.map(station => (
            <tr key={station}>
              <th className="tr-grid-st" scope="row">{stations[station]?.name}</th>
              {trains.map(train => {
                const point = pointAt(train, station)
                if (!point) return <td key={train.key} className="none" />
                const cell = renderCell(train, point)
                const isSelected = selected?.key === train.key && selected?.station === station
                const selectable = cell.selectable !== false
                return (
                  <td
                    key={train.key}
                    className={`${cell.className || ""} ${isSelected ? "sel" : ""} ${selectable ? "can" : ""}`}
                    title={cell.title}
                    onClick={selectable ? () => onSelect(train.key, station) : undefined}
                  >
                    {cell.content}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const KIND_LABELS = { stop: "停車", pass: "通過", turn: "折返し", prep: "発車前・到着後", stable: "留置", night: "夜間", shunt: "入換" }

/**
 * 駅の線のふさがり（選んだ時刻の前後）。レーン＝番線。
 */
export function OccupancyChart({ occ, tracks, center, onShift, highlightKeys = [], conflictItems = [], span = 3 * 3600 }) {
  const from = Math.floor((center - span / 2) / 1800) * 1800
  const to = from + span
  const width = 420
  const left = 60
  const laneHeight = 22
  const height = tracks.length * laneHeight + 22
  const x = sec => left + ((Math.min(Math.max(sec, from), to) - from) / (to - from)) * (width - left - 10)
  const ticks = []
  for (let t = Math.ceil(from / 1800) * 1800; t <= to; t += 1800) ticks.push(t)
  const highlight = new Set(highlightKeys)
  const conflictSet = new Set(conflictItems)
  return (
    <div className="tr-occ">
      <div className="tr-occ-head">
        <button type="button" className="tr-btn sm" onClick={() => onShift(-3600)} aria-label="1時間前へ">◀ 1時間</button>
        <span className="tr-sub">{clock(from)}〜{clock(to)}</span>
        <button type="button" className="tr-btn sm" onClick={() => onShift(3600)} aria-label="1時間後へ">1時間 ▶</button>
      </div>
      <svg className="tr-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="番線ごとのふさがり">
        {ticks.map(t => (
          <g key={t}>
            <line x1={x(t)} y1={0} x2={x(t)} y2={height - 16} className="tr-chart-grid" />
            <text x={x(t)} y={height - 3} className="tr-chart-tick" textAnchor="middle">{clock(t)}</text>
          </g>
        ))}
        {tracks.map((track, index) => (
          <g key={index} transform={`translate(0 ${index * laneHeight})`}>
            <text x={0} y={15} className="tr-chart-label">{track.kind === TRACK_KIND.stabling ? `${track.name}（${track.capacity || 1}）` : `${track.name}番線`}</text>
            <line x1={left} y1={laneHeight - 2} x2={width - 10} y2={laneHeight - 2} className="tr-chart-grid" />
            {occ.filter(item => item.track === index && item.end > from && item.start < to).map((item, i) => {
              const on = item.keys?.some(key => highlight.has(key))
              return (
                <rect
                  key={i}
                  className={`tr-occ-bar ${item.kind} ${on ? "on" : ""} ${conflictSet.has(item) ? "bad" : ""}`}
                  x={x(item.start)}
                  y={5}
                  width={Math.max(2, x(item.end) - x(item.start))}
                  height={13}
                  rx={2}
                >
                  <title>{`${item.label}（${KIND_LABELS[item.kind] || item.kind}）${clock(item.start, true)}〜${clock(item.end, true)}`}</title>
                </rect>
              )
            })}
          </g>
        ))}
      </svg>
      <div className="tr-occ-legend">
        <span><i className="tr-occ-bar stop" />停車</span>
        <span><i className="tr-occ-bar pass" />通過</span>
        <span><i className="tr-occ-bar turn" />折返し</span>
        <span><i className="tr-occ-bar stable" />留置・夜間</span>
        <span><i className="tr-occ-bar shunt" />入換</span>
        <span><i className="tr-occ-bar on" />選んだ列車</span>
        <span><i className="tr-occ-bar bad" />重なり</span>
      </div>
    </div>
  )
}
