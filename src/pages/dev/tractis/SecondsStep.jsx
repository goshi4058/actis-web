// TrACTIS 手順2: 秒の調整（任意）
// 旧 OuDia の時刻は分まで。各駅の着発に秒を足す（元の時刻からのずれとして持ち、元の .oud は変えない）。

import { useMemo, useState } from "react"
import { trainsOf, findTrain, clock, parseClock, signed, timeProblems, pointAt } from "../../../tractis/trainModel.js"
import { GridFilters, TimetableGrid, filterTrains } from "./common.jsx"

function countAdjusted(seconds) {
  let cells = 0
  let trains = 0
  Object.values(seconds || {}).forEach(byStation => {
    const n = Object.values(byStation || {}).filter(pair => pair?.[0] || pair?.[1]).length
    if (n) { trains++; cells += n }
  })
  return { cells, trains }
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

export default function SecondsStep({ file, model, effModel, stations, types, seconds, setSecond, setSecondsForDia, onNext }) {
  const diagrams = file.summary.diagrams
  const [dia, setDia] = useState(diagrams[0]?.index ?? 0)
  const [dir, setDir] = useState(0)
  const [hour, setHour] = useState("all")
  const [type, setType] = useState("all")
  const [selected, setSelected] = useState(null)
  const [ruleType, setRuleType] = useState("all")
  const [ruleShift, setRuleShift] = useState(15)
  const [ruleWithStart, setRuleWithStart] = useState(false)
  const [dwellStation, setDwellStation] = useState(stations[1]?.index ?? 0)
  const [dwellType, setDwellType] = useState("all")
  const [dwellSec, setDwellSec] = useState(30)
  const [message, setMessage] = useState("")

  const trains = useMemo(() => filterTrains(trainsOf(effModel, dia), { dir, hour, type }), [effModel, dia, dir, hour, type])
  const diaSeconds = seconds?.[dia] || {}
  const summary = countAdjusted(diaSeconds)

  const problemsByKey = useMemo(() => {
    const map = new Map()
    for (const train of trainsOf(effModel, dia)) {
      const list = timeProblems(train)
      if (list.length) map.set(train.key, new Set(list.map(item => item.station)))
    }
    return map
  }, [effModel, dia])

  const selectedTrain = selected ? findTrain(effModel, dia, selected.key) : null
  const selectedPoint = selectedTrain ? pointAt(selectedTrain, selected.station) : null

  const renderCell = (train, point) => {
    if (point.isPass) {
      return { content: <span className="tr-pass">レ</span>, className: "pass", selectable: false, title: "通過" }
    }
    const adjusted = point.da || point.dd
    const bad = problemsByKey.get(train.key)?.has(point.station)
    const lines = []
    if (point.arr !== null && point.dep !== null && (point.oArr !== point.oDep || point.da !== point.dd)) {
      lines.push(<span key="a" className={point.da ? "adj" : ""}>{clock(point.arr, Boolean(point.arr % 60))}</span>)
      lines.push(<span key="d" className={point.dd ? "adj" : ""}>{clock(point.dep, Boolean(point.dep % 60))}</span>)
    } else {
      const time = point.dep ?? point.arr
      lines.push(<span key="t" className={adjusted ? "adj" : ""}>{clock(time, Boolean(time % 60))}{point.isEnd ? " 着" : ""}</span>)
    }
    return {
      content: <span className="tr-cell-times">{lines}</span>,
      className: `${adjusted ? "adjusted" : ""} ${bad ? "bad" : ""}`,
      title: bad ? "時刻が前の駅より早い・着より発が早いなど" : undefined,
    }
  }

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
    <main className="tr-work">
      <section className="tr-card tr-work-main">
        <div className="tr-list-head">
          <div>
            <h2>秒の調整 <span className="tr-pill gray">任意</span></h2>
            <p className="tr-sub">旧 OuDia の時刻は分までです。必要なら、着発に秒を足してください（元の .oud は書き換えません）。番線の重なりの判定にも使います。</p>
          </div>
          <span className="tr-spacer" />
          <span className="tr-pill prop">調整済み {summary.trains} 本・{summary.cells} か所</span>
          {problemsByKey.size > 0 && <span className="tr-pill warn">時刻の順番がおかしい列車 {problemsByKey.size} 本</span>}
        </div>
        <GridFilters diagrams={diagrams} dia={dia} setDia={value => { setDia(value); setSelected(null) }} dir={dir} setDir={value => { setDir(value); setSelected(null) }} hour={hour} setHour={setHour} type={type} setType={setType} types={types} />
        <TimetableGrid trains={trains} stations={stations} dir={dir} selected={selected} onSelect={(key, station) => setSelected({ key, station })} renderCell={renderCell} />
        <p className="tr-sub tr-grid-note">セルを選ぶと右で秒を入れられます。青い時刻は調整したところ、赤は時刻の順番がおかしいところです。</p>
      </section>

      <aside className="tr-work-side">
        <section className="tr-card tr-panel">
          {selectedTrain && selectedPoint ? (
            <>
              <div className="tr-detail-head">
                <div>
                  <h2 className="tr-big">{selectedTrain.label}</h2>
                  <p className="tr-sub">{stations[selected.station]?.name}{selectedPoint.isStart ? "（始発）" : selectedPoint.isEnd ? "（終着）" : ""}</p>
                </div>
              </div>
              <SideEditor
                key={`${selected.key}|${selected.station}|a`}
                label="着"
                original={selectedPoint.oArr}
                delta={selectedPoint.da}
                onChange={value => setSecond(dia, selected.key, selected.station, 0, value)}
              />
              <SideEditor
                key={`${selected.key}|${selected.station}|d`}
                label="発"
                original={selectedPoint.oDep}
                delta={selectedPoint.dd}
                onChange={value => setSecond(dia, selected.key, selected.station, 1, value)}
              />
              {selectedPoint.arr !== null && selectedPoint.dep !== null && (
                <p className="tr-sub">停車時間 {selectedPoint.dep - selectedPoint.arr} 秒</p>
              )}
              <p className="tr-sub">時刻は「5:47:15」のように直接入れることもできます。分をまたいでも大丈夫です。</p>
            </>
          ) : (
            <p className="tr-sub">表のセルを選んでください。</p>
          )}
        </section>

        <section className="tr-card tr-panel">
          <h2>まとめて調整（{dir === 0 ? "下り" : "上り"}・このダイヤ）</h2>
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
        </section>

        <div className="tr-actions">
          <button type="button" className="tr-btn pri" onClick={onNext}>駅の配線へ →</button>
        </div>
      </aside>
    </main>
  )
}
