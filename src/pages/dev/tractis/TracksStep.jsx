// TrACTIS 手順4: 番線の割り当て
// 駅の配線に合わせて自動で割り当て、重なり（赤）や向きの合わない線を直す。

import { useMemo, useState } from "react"
import { trainsOf, findTrain, clock, pointAt } from "../../../tractis/trainModel.js"
import { TRACK_KIND } from "../../../tractis/trackProposal.js"
import { isPlatform, dirFits, countAssigned } from "../../../tractis/trackAssign.js"
import { GridFilters, TimetableGrid, OccupancyChart, filterTrains } from "./common.jsx"

const MOVABLE = new Set(["stop", "pass", "turn", "prep", "night"])

function trackName(stations, station, index) {
  const track = stations[station]?.tracks?.[index]
  if (!track) return index === undefined ? "" : "?"
  return track.name
}

// 重なりを解く候補: 重なっている区間の列車を、空いているホームへ移す
function suggestionsFor(conflict, occ, stations, model, dia) {
  const result = []
  const tracks = stations[conflict.station]?.tracks || []
  for (const item of conflict.items) {
    if (!MOVABLE.has(item.kind) || !item.keys?.length) continue
    const train = findTrain(model, dia, item.keys[0])
    for (let index = 0; index < tracks.length; index++) {
      if (index === item.track || !isPlatform(tracks[index])) continue
      const busy = occ.some(other => other.station === conflict.station && other.track === index && other.owner !== item.owner
        && other.start < item.end && item.start < other.end)
      if (busy) continue
      result.push({
        label: `${item.label} を ${tracks[index].name}番線へ${train && !dirFits(tracks[index], train.dir) ? "（向きが違う線）" : ""}`,
        moves: item.keys.map(key => [key, conflict.station, index]),
        fits: train ? dirFits(tracks[index], train.dir) : true,
      })
    }
  }
  result.sort((a, b) => Number(b.fits) - Number(a.fits))
  const seen = new Set()
  return result.filter(item => (seen.has(item.label) ? false : seen.add(item.label))).slice(0, 4)
}

export default function TracksStep({ file, effModel, stations, types, work, analysis, setTracks, clearManual, reassign, replan, stationsChanged, onNext }) {
  const diagrams = file.summary.diagrams
  const [dia, setDia] = useState(diagrams[0]?.index ?? 0)
  const [dir, setDir] = useState(0)
  const [hour, setHour] = useState("all")
  const [type, setType] = useState("all")
  const [selected, setSelected] = useState(null)
  const [center, setCenter] = useState(null)

  const assign = work.assign?.[dia] || {}
  const manual = work.manual?.[dia] || {}
  const { occ, conflicts, dirWarnings } = analysis[dia] || { occ: [], conflicts: [], dirWarnings: [] }
  const trains = useMemo(() => filterTrains(trainsOf(effModel, dia), { dir, hour, type }), [effModel, dia, dir, hour, type])
  const progress = useMemo(() => countAssigned(effModel, dia, assign), [effModel, dia, assign])

  const conflictCells = useMemo(() => {
    const set = new Set()
    for (const conflict of conflicts) for (const item of conflict.items) for (const key of item.keys || []) set.add(`${key}|${conflict.station}`)
    return set
  }, [conflicts])
  const warnCells = useMemo(() => new Set(dirWarnings.map(item => `${item.key}|${item.station}`)), [dirWarnings])

  const selectedTrain = selected ? findTrain(effModel, dia, selected.key) : null
  const selectedPoint = selectedTrain ? pointAt(selectedTrain, selected.station) : null
  const selectedTime = selectedPoint ? (selectedPoint.arr ?? selectedPoint.dep) : null
  const chartCenter = center ?? selectedTime ?? 8 * 3600

  const select = (key, station) => {
    setSelected({ key, station })
    setCenter(null)
  }

  const jumpTo = (key, station) => {
    const train = findTrain(effModel, dia, key)
    if (train) {
      setDir(train.dir)
      setHour("all")
      setType("all")
    }
    select(key, station)
  }

  const renderCell = (train, point) => {
    const index = assign[train.key]?.[point.station]
    const cellKey = `${train.key}|${point.station}`
    const name = trackName(stations, point.station, index)
    const classes = [
      point.isPass ? "pass" : "",
      index === undefined ? "unset" : "",
      manual[cellKey] ? "manual" : "",
      conflictCells.has(cellKey) ? "bad" : warnCells.has(cellKey) ? "warn" : "",
    ].join(" ")
    return {
      content: index === undefined ? "—" : point.isPass ? `(${name})` : name,
      className: classes,
      title: `${clock(point.arr ?? point.dep, true)}${point.isPass ? " 通過" : ""}${manual[cellKey] ? " · 手で決めた番線" : ""}`,
    }
  }

  const stationOcc = selected ? occ.filter(item => item.station === selected.station) : []
  const conflictItems = selected ? conflicts.filter(item => item.station === selected.station).flatMap(item => item.items) : []
  const selectedTracks = selected ? stations[selected.station]?.tracks || [] : []
  const currentIndex = selected ? assign[selected.key]?.[selected.station] : undefined

  const issues = conflicts.length + dirWarnings.length
  const diaTitle = diagrams.length > 1 ? `（${diagrams.find(item => item.index === dia)?.name}）` : ""

  return (
    <main className="tr-work">
      <section className="tr-card tr-work-main">
        <div className="tr-list-head">
          <div>
            <h2>番線の割り当て{diaTitle}</h2>
            <p className="tr-sub">駅の配線に合わせて自動で割り当てました。通過は主本線、待避する列車は副本線、折り返す列車は同じ線を優先しています。</p>
          </div>
          <span className="tr-spacer" />
          <span className="tr-pill prop">割り当て済み {progress.done}/{progress.total}</span>
          {conflicts.length > 0 ? <span className="tr-pill warn">重なり {conflicts.length}</span> : <span className="tr-pill ok">重なりなし</span>}
          {dirWarnings.length > 0 && <span className="tr-pill edit">向きの違う線 {dirWarnings.length}</span>}
        </div>
        {stationsChanged && (
          <div className="tr-banner">
            <span>駅の配線が、割り当てたときから変わっています。</span>
            <button type="button" className="tr-btn sm" onClick={() => replan()}>番線と入換を作り直す</button>
          </div>
        )}
        <GridFilters diagrams={diagrams} dia={dia} setDia={value => { setDia(value); setSelected(null) }} dir={dir} setDir={value => { setDir(value); setSelected(null) }} hour={hour} setHour={setHour} type={type} setType={setType} types={types}>
          <button type="button" className="tr-btn sm" onClick={() => reassign(dia)}>自動で割り当て直す</button>
          <button type="button" className="tr-btn sm" disabled={!Object.keys(manual).length} onClick={() => { if (window.confirm("手で直した番線も含めて、このダイヤをすべて自動の割り当てに戻しますか？")) clearManual(dia) }}>すべて自動に戻す</button>
        </GridFilters>
        <TimetableGrid trains={trains} stations={stations} dir={dir} selected={selected} onSelect={select} renderCell={renderCell} />
        <div className="tr-legend">
          <span><i className="tr-key bad" />重なり</span>
          <span><i className="tr-key warn" />向きの違う線</span>
          <span><i className="tr-key manual" />手で決めた番線</span>
          <span>(2) 通過する線</span>
          <span>「自動で割り当て直す」は手で決めた番線を残します</span>
        </div>
      </section>

      <aside className="tr-work-side">
        <section className="tr-card tr-panel">
          {selectedTrain && selectedPoint ? (
            <>
              <div className="tr-detail-head">
                <div>
                  <h2 className="tr-big">{selectedTrain.label}</h2>
                  <p className="tr-sub">
                    {stations[selected.station]?.name} · {selectedPoint.isPass ? `通過 ${clock(selectedPoint.arr, true)}` : `${selectedPoint.arr !== null ? `着 ${clock(selectedPoint.arr, true)}` : ""}${selectedPoint.arr !== null && selectedPoint.dep !== null ? " / " : ""}${selectedPoint.dep !== null ? `発 ${clock(selectedPoint.dep, true)}` : ""}`}
                    {selectedPoint.isStart ? "（始発）" : selectedPoint.isEnd ? "（終着）" : ""}
                  </p>
                </div>
                <span className="tr-spacer" />
                {manual[`${selected.key}|${selected.station}`] && <span className="tr-pill edit">手で決めた</span>}
              </div>
              <div className="tr-track-pick" role="group" aria-label="番線">
                {selectedTracks.map((track, index) => {
                  if (!isPlatform(track)) return null
                  const fits = dirFits(track, selectedTrain.dir)
                  return (
                    <button
                      type="button"
                      key={index}
                      className={`${currentIndex === index ? "on" : ""} ${fits ? "" : "off-dir"}`}
                      onClick={() => setTracks(dia, [[selected.key, selected.station, index]])}
                      title={fits ? "" : "向きが違う線です"}
                    >
                      {track.name}
                      <small>{["下り", "上り", "兼用"][track.dir]}</small>
                    </button>
                  )
                })}
                {!selectedTracks.some(isPlatform) && <p className="tr-sub">この駅にはホームがありません。駅の配線でホームを足してください。</p>}
              </div>
              <div className="tr-actions tr-actions-left">
                <button type="button" className="tr-btn sm" disabled={!manual[`${selected.key}|${selected.station}`]} onClick={() => setTracks(dia, [[selected.key, selected.station, null]])}>自動の割り当てに戻す</button>
              </div>
              <OccupancyChart
                occ={stationOcc}
                tracks={selectedTracks}
                center={chartCenter}
                onShift={delta => setCenter(chartCenter + delta)}
                highlightKeys={[selected.key]}
                conflictItems={conflictItems}
              />
            </>
          ) : (
            <p className="tr-sub">表のセルを選ぶと、番線を変えたり、その駅の線のふさがりを見たりできます。</p>
          )}
        </section>

        <section className="tr-card tr-panel">
          <h2>確認が必要なところ <span className="tr-pill gray">{issues}</span></h2>
          {issues === 0 && <p className="tr-sub">ありません。</p>}
          <ul className="tr-issues">
            {conflicts.slice(0, 40).map((conflict, index) => {
              const first = conflict.items.find(item => item.keys?.length)
              const suggestions = suggestionsFor(conflict, occ, stations, effModel, dia)
              return (
                <li key={`c${index}`} className="bad">
                  <button type="button" className="tr-issue-title" onClick={() => first && jumpTo(first.keys[0], conflict.station)}>
                    {stations[conflict.station]?.name} {trackName(stations, conflict.station, conflict.track)}{stations[conflict.station]?.tracks?.[conflict.track]?.kind === TRACK_KIND.stabling ? "" : "番線"}
                    ・{conflict.kind === "capacity" ? "容量オーバー" : "重なり"} {clock(conflict.start, true)}〜{clock(conflict.end, true)}
                  </button>
                  <span className="tr-sub">{[...new Set(conflict.items.map(item => item.label))].join(" / ")}</span>
                  {suggestions.length > 0 && (
                    <div className="tr-fixes">
                      {suggestions.map(suggestion => (
                        <button type="button" key={suggestion.label} className="tr-btn sm" onClick={() => setTracks(dia, suggestion.moves)}>{suggestion.label}</button>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
            {conflicts.length > 40 && <li className="tr-sub">ほか {conflicts.length - 40} 件</li>}
            {dirWarnings.slice(0, 20).map((warning, index) => {
              const train = findTrain(effModel, dia, warning.key)
              return (
                <li key={`w${index}`} className="warn">
                  <button type="button" className="tr-issue-title" onClick={() => jumpTo(warning.key, warning.station)}>
                    {stations[warning.station]?.name}・{train?.label}
                  </button>
                  <span className="tr-sub">{warning.kind === "dir" ? "向きの違う線に入っています" : warning.kind === "stabling" ? "留置線に入っています" : "番線が配線にありません"}</span>
                </li>
              )
            })}
            {dirWarnings.length > 20 && <li className="tr-sub">ほか {dirWarnings.length - 20} 件</li>}
          </ul>
        </section>
        <div className="tr-actions">
          <button type="button" className="tr-btn pri" onClick={onNext}>運用・運番へ →</button>
        </div>
      </aside>
    </main>
  )
}
