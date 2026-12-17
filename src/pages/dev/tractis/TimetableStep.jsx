// TrACTIS 手順3: 時刻・番線
// 秒の調整と番線の割り当てを1つの画面で行う。表のセルに時刻と番線を並べ、右で両方を直せる。
// 秒は元の時刻からのずれとして持ち（元の .oud は変えない）、番線の重なりの判定にもそのまま効く。

import { useMemo, useState } from "react"
import { trainsOf, findTrain, clock, parseClock, signed, timeProblems, pointAt } from "../../../tractis/trainModel.js"
import { TRACK_KIND } from "../../../tractis/trackProposal.js"
import { isPlatform, dirFits, countAssigned } from "../../../tractis/trackAssign.js"
import { GridFilters, TimetableGrid, OccupancyChart, filterTrains } from "./common.jsx"

// 「まだ何もない」ときの共通の空オブジェクト（毎回 {} を作ると useMemo が毎回計算し直すため）
const EMPTY = Object.freeze({})

const MOVABLE = new Set(["stop", "pass", "turn", "prep", "night"])

function trackName(stations, station, index) {
  const track = stations[station]?.tracks?.[index]
  if (!track) return index === undefined ? "" : "?"
  return track.name
}

function countAdjusted(seconds) {
  let cells = 0
  let trains = 0
  Object.values(seconds || {}).forEach(byStation => {
    const n = Object.values(byStation || {}).filter(pair => pair?.[0] || pair?.[1]).length
    if (n) { trains++; cells += n }
  })
  return { cells, trains }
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

function SideEditor({ label, original, delta, onChange }) {
  const [text, setText] = useState(null)
  if (original === null || original === undefined) return null
  const current = original + delta
  const commit = () => {
    if (text === null) return
    const parsed = parseClock(text, current)
    if (parsed !== null) onChange(parsed - original)
    setText(null)
  }
  return (
    <div className="tr-sec-side">
      <span className="tr-sec-label">{label}</span>
      <span className="tr-sub">元 {clock(original)}</span>
      <input
        className="tr-input tr-sec-input"
        value={text ?? clock(current, true)}
        onChange={event => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={event => { if (event.key === "Enter") { commit(); event.currentTarget.blur() } if (event.key === "Escape") setText(null) }}
        aria-label={`${label}の時刻（時:分:秒）`}
      />
      <span className={`tr-sec-delta ${delta ? "on" : ""}`}>{signed(delta)}秒</span>
      <div className="tr-sec-btns">
        {[-15, -5, 5, 15].map(step => (
          <button type="button" key={step} className="tr-btn sm" onClick={() => onChange(delta + step)}>{step > 0 ? `+${step}` : step}</button>
        ))}
        <button type="button" className="tr-btn sm" disabled={!delta} onClick={() => onChange(0)}>元に戻す</button>
      </div>
    </div>
  )
}

function SecondsRules({ model, effModel, dia, dir, stations, types, diaSeconds, setSecondsForDia }) {
  const [ruleType, setRuleType] = useState("all")
  const [ruleShift, setRuleShift] = useState(15)
  const [ruleWithStart, setRuleWithStart] = useState(false)
  const [dwellStation, setDwellStation] = useState(stations[1]?.index ?? 0)
  const [dwellType, setDwellType] = useState("all")
  const [dwellSec, setDwellSec] = useState(30)
  const [message, setMessage] = useState("")
  const summary = countAdjusted(diaSeconds)

  const applyShiftRule = () => {
    let changed = 0
    const next = { ...diaSeconds }
    for (const train of trainsOf(model, dia)) {
      if (train.dir !== dir) continue
      if (ruleType !== "all" && String(train.typeIndex) !== ruleType) continue
      const byStation = { ...(next[train.key] || {}) }
      for (const point of train.points) {
        if (point.isPass || point.isEnd || point.dep === null) continue
        if (point.isStart && !ruleWithStart) continue
        const pair = byStation[point.station] || [0, 0]
        byStation[point.station] = [pair[0], Number(ruleShift) || 0]
        changed++
      }
      next[train.key] = byStation
    }
    setSecondsForDia(dia, next)
    setMessage(`${changed} か所の発車を ${signed(Number(ruleShift) || 0)} 秒にしました`)
  }

  const applyDwellRule = () => {
    let changed = 0
    const next = { ...diaSeconds }
    for (const train of trainsOf(effModel, dia)) {
      if (train.dir !== dir) continue
      if (dwellType !== "all" && String(train.typeIndex) !== dwellType) continue
      const point = pointAt(train, Number(dwellStation))
      if (!point || point.isPass || point.isStart || point.isEnd || point.arr === null || point.oDep === null) continue
      const byStation = { ...(next[train.key] || {}) }
      const pair = byStation[point.station] || [0, 0]
      byStation[point.station] = [pair[0], point.arr + (Number(dwellSec) || 0) - point.oDep]
      next[train.key] = byStation
      changed++
    }
    setSecondsForDia(dia, next)
    setMessage(`${changed} 本の停車時間を ${Number(dwellSec) || 0} 秒にしました`)
  }

  const clearDia = () => {
    if (!summary.cells) return
    if (!window.confirm("このダイヤの秒の調整を、すべて消しますか？")) return
    setSecondsForDia(dia, {})
    setMessage("このダイヤの秒の調整を消しました")
  }

  return (
    <details className="tr-card tr-panel tr-fold">
      <summary><h2>秒をまとめて調整（{dir === 0 ? "下り" : "上り"}・このダイヤ）</h2></summary>
      <div className="tr-rule">
        <select className="tr-input" value={ruleType} onChange={event => setRuleType(event.target.value)} aria-label="種別">
          <option value="all">すべての種別</option>
          {types.map(item => <option key={item.index} value={String(item.index)}>{item.name}</option>)}
        </select>
        <span>の発車を各駅</span>
        <input className="tr-input tr-num" type="number" step="5" value={ruleShift} onChange={event => setRuleShift(event.target.value)} aria-label="ずらす秒" />
        <span>秒</span>
        <label className="tr-check"><input type="checkbox" checked={ruleWithStart} onChange={event => setRuleWithStart(event.target.checked)} />始発駅も</label>
        <button type="button" className="tr-btn sm" onClick={applyShiftRule}>当てはめる</button>
      </div>
      <div className="tr-rule">
        <select className="tr-input" value={dwellStation} onChange={event => setDwellStation(Number(event.target.value))} aria-label="駅">
          {stations.map(station => <option key={station.index} value={station.index}>{station.name}</option>)}
        </select>
        <span>で</span>
        <select className="tr-input" value={dwellType} onChange={event => setDwellType(event.target.value)} aria-label="種別">
          <option value="all">すべての種別</option>
          {types.map(item => <option key={item.index} value={String(item.index)}>{item.name}</option>)}
        </select>
        <span>の停車時間を</span>
        <input className="tr-input tr-num" type="number" step="5" min="0" value={dwellSec} onChange={event => setDwellSec(event.target.value)} aria-label="停車時間（秒）" />
        <span>秒に</span>
        <button type="button" className="tr-btn sm" onClick={applyDwellRule}>当てはめる</button>
      </div>
      {message && <p className="tr-sub tr-done" role="status">{message}</p>}
      <div className="tr-actions">
        <button type="button" className="tr-btn sm" onClick={clearDia} disabled={!summary.cells}>このダイヤの秒を全部消す</button>
      </div>
      <p className="tr-sub">通過駅の時刻は、前後の駅から割り振った目安なので調整できません。</p>
    </details>
  )
}

export default function TimetableStep({ file, model, effModel, stations, types, work, analysis, setSecond, setSecondsForDia, setTracks, clearManual, reassign, replan, stationsChanged, onNext }) {
  const diagrams = file.summary.diagrams
  const [dia, setDia] = useState(diagrams[0]?.index ?? 0)
  const [dir, setDir] = useState(0)
  const [hour, setHour] = useState("all")
  const [type, setType] = useState("all")
  const [selected, setSelected] = useState(null)
  const [center, setCenter] = useState(null)

  const assign = work.assign?.[dia] || EMPTY
  const manual = work.manual?.[dia] || EMPTY
  const diaSeconds = work.seconds?.[dia] || EMPTY
  const secondsSummary = countAdjusted(diaSeconds)
  const { occ, conflicts, dirWarnings } = analysis[dia] || { occ: [], conflicts: [], dirWarnings: [] }
  const trains = useMemo(() => filterTrains(trainsOf(effModel, dia), { dir, hour, type }), [effModel, dia, dir, hour, type])
  const progress = useMemo(() => countAssigned(effModel, dia, assign), [effModel, dia, assign])

  const problemsByKey = useMemo(() => {
    const map = new Map()
    for (const train of trainsOf(effModel, dia)) {
      const list = timeProblems(train)
      if (list.length) map.set(train.key, new Set(list.map(item => item.station)))
    }
    return map
  }, [effModel, dia])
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
    const cellKey = `${train.key}|${point.station}`
    const index = assign[train.key]?.[point.station]
    const name = trackName(stations, point.station, index)
    const conflict = conflictCells.has(cellKey)
    const timeBad = problemsByKey.get(train.key)?.has(point.station)
    const trackBadge = (
      <span className={`tr-cell-track ${index === undefined ? "unset" : ""} ${manual[cellKey] ? "manual" : ""} ${conflict ? "bad" : warnCells.has(cellKey) ? "warn" : ""}`}>
        {index === undefined ? "—" : point.isPass ? `(${name})` : name}
      </span>
    )
    let times
    if (point.isPass) {
      times = <span key="t" className="tr-pass">レ</span>
    } else if (point.arr !== null && point.dep !== null && (point.oArr !== point.oDep || point.da !== point.dd)) {
      times = [
        <span key="a" className={point.da ? "adj" : ""}>{clock(point.arr, Boolean(point.arr % 60))}</span>,
        <span key="d" className={point.dd ? "adj" : ""}>{clock(point.dep, Boolean(point.dep % 60))}</span>,
      ]
    } else {
      const time = point.dep ?? point.arr
      times = <span key="t" className={point.da || point.dd ? "adj" : ""}>{clock(time, Boolean(time % 60))}{point.isEnd ? " 着" : ""}</span>
    }
    const titles = []
    if (timeBad) titles.push("時刻が前の駅より早い・着より発が早いなど")
    if (conflict) titles.push("番線が重なっています")
    else if (warnCells.has(cellKey)) titles.push("向きの違う線です")
    if (manual[cellKey]) titles.push("手で決めた番線")
    return {
      content: <span className="tr-cell-tt"><span className="tr-cell-times">{times}</span>{trackBadge}</span>,
      className: `${point.isPass ? "pass" : ""} ${point.da || point.dd ? "adjusted" : ""} ${timeBad || conflict ? "bad" : ""}`,
      title: titles.join(" · ") || undefined,
    }
  }

  const stationOcc = selected ? occ.filter(item => item.station === selected.station) : []
  const conflictItems = selected ? conflicts.filter(item => item.station === selected.station).flatMap(item => item.items) : []
  const selectedTracks = selected ? stations[selected.station]?.tracks || [] : []
  const currentIndex = selected ? assign[selected.key]?.[selected.station] : undefined
  const issues = conflicts.length + dirWarnings.length + problemsByKey.size
  const diaTitle = diagrams.length > 1 ? `（${diagrams.find(item => item.index === dia)?.name}）` : ""

  return (
    <main className="tr-work">
      <section className="tr-card tr-work-main">
        <div className="tr-list-head">
          <div>
            <h2>時刻・番線{diaTitle}</h2>
            <p className="tr-sub">セルを選ぶと、秒の調整と番線の変更ができます。番線は駅の配線に合わせて自動で割り当てました（通過は主本線、待避する列車は副本線、折り返す列車は同じ線を優先）。</p>
          </div>
          <span className="tr-spacer" />
          <span className="tr-pill prop">秒の調整 {secondsSummary.trains} 本・{secondsSummary.cells} か所</span>
          <span className="tr-pill prop">番線 {progress.done}/{progress.total}</span>
          {conflicts.length > 0 ? <span className="tr-pill warn">重なり {conflicts.length}</span> : <span className="tr-pill ok">重なりなし</span>}
          {dirWarnings.length > 0 && <span className="tr-pill edit">向きの違う線 {dirWarnings.length}</span>}
          {problemsByKey.size > 0 && <span className="tr-pill warn">時刻の順番 {problemsByKey.size} 本</span>}
        </div>
        {stationsChanged && (
          <div className="tr-banner">
            <span>駅の配線が、割り当てたときから変わっています。</span>
            <button type="button" className="tr-btn sm" onClick={() => replan()}>番線と入換を作り直す</button>
          </div>
        )}
        <GridFilters diagrams={diagrams} dia={dia} setDia={value => { setDia(value); setSelected(null) }} dir={dir} setDir={value => { setDir(value); setSelected(null) }} hour={hour} setHour={setHour} type={type} setType={setType} types={types}>
          <button type="button" className="tr-btn sm" onClick={() => reassign(dia)}>番線を自動で割り当て直す</button>
          <button type="button" className="tr-btn sm" disabled={!Object.keys(manual).length} onClick={() => { if (window.confirm("手で直した番線も含めて、このダイヤをすべて自動の割り当てに戻しますか？")) clearManual(dia) }}>番線をすべて自動に戻す</button>
        </GridFilters>
        <TimetableGrid trains={trains} stations={stations} dir={dir} selected={selected} onSelect={select} renderCell={renderCell} />
        <div className="tr-legend">
          <span><span className="tr-cell-time-key">5:47:15</span>調整した時刻</span>
          <span><i className="tr-key bad" />重なり・時刻の順番</span>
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
                  <p className="tr-sub">{stations[selected.station]?.name}{selectedPoint.isPass ? "（通過）" : selectedPoint.isStart ? "（始発）" : selectedPoint.isEnd ? "（終着）" : ""}</p>
                </div>
                <span className="tr-spacer" />
                {manual[`${selected.key}|${selected.station}`] && <span className="tr-pill edit">番線を手で決めた</span>}
              </div>

              <h3 className="tr-panel-sub">時刻</h3>
              {selectedPoint.isPass ? (
                <p className="tr-sub">通過 {clock(selectedPoint.arr, true)}（前後の駅から割り振った目安なので調整できません）</p>
              ) : (
                <>
                  <SideEditor key={`${selected.key}|${selected.station}|a`} label="着" original={selectedPoint.oArr} delta={selectedPoint.da} onChange={value => setSecond(dia, selected.key, selected.station, 0, value)} />
                  <SideEditor key={`${selected.key}|${selected.station}|d`} label="発" original={selectedPoint.oDep} delta={selectedPoint.dd} onChange={value => setSecond(dia, selected.key, selected.station, 1, value)} />
                  {selectedPoint.arr !== null && selectedPoint.dep !== null && <p className="tr-sub">停車時間 {selectedPoint.dep - selectedPoint.arr} 秒 · 「5:47:15」のように直接入れても大丈夫です（分をまたいでも可）</p>}
                </>
              )}

              <h3 className="tr-panel-sub">番線</h3>
              <div className="tr-track-pick" role="group" aria-label="番線">
                {selectedTracks.map((track, index) => {
                  if (!isPlatform(track)) return null
                  const fits = dirFits(track, selectedTrain.dir)
                  return (
                    <button type="button" key={index} className={`${currentIndex === index ? "on" : ""} ${fits ? "" : "off-dir"}`} onClick={() => setTracks(dia, [[selected.key, selected.station, index]])} title={fits ? "" : "向きが違う線です"}>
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
              <OccupancyChart occ={stationOcc} tracks={selectedTracks} center={chartCenter} onShift={delta => setCenter(chartCenter + delta)} highlightKeys={[selected.key]} conflictItems={conflictItems} />
            </>
          ) : (
            <p className="tr-sub">表のセルを選ぶと、秒の調整・番線の変更・その駅の線のふさがりの確認ができます。</p>
          )}
        </section>

        <section className="tr-card tr-panel">
          <h2>確認が必要なところ <span className="tr-pill gray">{issues}</span></h2>
          {issues === 0 && <p className="tr-sub">ありません。</p>}
          <ul className="tr-issues">
            {[...problemsByKey.entries()].slice(0, 20).map(([key, set]) => {
              const train = findTrain(effModel, dia, key)
              const station = [...set][0]
              return (
                <li key={`p${key}`} className="bad">
                  <button type="button" className="tr-issue-title" onClick={() => jumpTo(key, station)}>{stations[station]?.name}・{train?.label}</button>
                  <span className="tr-sub">時刻の順番がおかしくなっています（秒の調整を見直してください）</span>
                </li>
              )
            })}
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
                      {suggestions.map(suggestion => <button type="button" key={suggestion.label} className="tr-btn sm" onClick={() => setTracks(dia, suggestion.moves)}>{suggestion.label}</button>)}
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
                  <button type="button" className="tr-issue-title" onClick={() => jumpTo(warning.key, warning.station)}>{stations[warning.station]?.name}・{train?.label}</button>
                  <span className="tr-sub">{warning.kind === "dir" ? "向きの違う線に入っています" : warning.kind === "stabling" ? "留置線に入っています" : "番線が配線にありません"}</span>
                </li>
              )
            })}
            {dirWarnings.length > 20 && <li className="tr-sub">ほか {dirWarnings.length - 20} 件</li>}
          </ul>
        </section>

        <SecondsRules model={model} effModel={effModel} dia={dia} dir={dir} stations={stations} types={types} diaSeconds={diaSeconds} setSecondsForDia={setSecondsForDia} />

        <div className="tr-actions">
          <button type="button" className="tr-btn pri" onClick={onNext}>運用・運番へ →</button>
        </div>
      </aside>
    </main>
  )
}
