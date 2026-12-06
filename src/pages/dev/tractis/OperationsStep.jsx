// TrACTIS 手順5: 運用・運番・入換
// 同じ駅で終着 → 始発をつないだ推測の運用を、分けたり・つないだり・入換を直したりする。

import { useMemo, useState } from "react"
import { trainsOf, findTrain, clock, parseClock } from "../../../tractis/trainModel.js"
import { TRACK_KIND } from "../../../tractis/trackProposal.js"
import { locateTrains, opTrains, shuntKind, appendCandidates } from "../../../tractis/operations.js"
import { DiaTabs } from "./common.jsx"

function TimeInput({ value, onChange, label }) {
  const [text, setText] = useState(null)
  const commit = () => {
    if (text === null) return
    if (!text.trim()) onChange(null)
    else {
      const parsed = parseClock(text, value ?? 12 * 3600)
      if (parsed !== null) onChange(parsed)
    }
    setText(null)
  }
  return (
    <input
      className="tr-input tr-time"
      value={text ?? (value === null || value === undefined ? "" : clock(value, true))}
      placeholder="未定"
      onChange={event => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={event => { if (event.key === "Enter") { commit(); event.currentTarget.blur() } if (event.key === "Escape") setText(null) }}
      aria-label={label}
    />
  )
}

function TrackSelect({ tracks, value, onChange, label, locked }) {
  if (locked) {
    const track = tracks[value]
    return <span className="tr-locked" title="列車の番線に合わせています（番線の割り当てで変えられます）">{track ? `${track.name}${track.kind === TRACK_KIND.stabling ? "" : "番線"}` : "未定"}</span>
  }
  return (
    <select className="tr-input tr-track-sel" value={value ?? ""} onChange={event => onChange(event.target.value === "" ? null : Number(event.target.value))} aria-label={label}>
      <option value="">未定</option>
      {tracks.map((track, index) => <option key={index} value={index}>{track.kind === TRACK_KIND.stabling ? `${track.name}（留置線）` : `${track.name}番線`}</option>)}
    </select>
  )
}

function opSummary(model, dia, op, stations) {
  const keys = opTrains(op)
  const first = findTrain(model, dia, keys[0])
  const last = findTrain(model, dia, keys[keys.length - 1])
  return {
    first,
    last,
    trainCount: keys.length,
    shuntCount: op.items.length - keys.length,
    from: first ? `${stations[first.first.station]?.name} ${clock(first.start)}` : "",
    to: last ? `${stations[last.last.station]?.name} ${clock(last.end)}` : "",
  }
}

export default function OperationsStep({ file, effModel, stations, work, analysis, editOps, onRenumber, onRebuild }) {
  const diagrams = file.summary.diagrams
  const [dia, setDia] = useState(diagrams[0]?.index ?? 0)
  const [selectedId, setSelectedId] = useState(null)
  const [appendChoice, setAppendChoice] = useState("")

  const ops = useMemo(() => work.ops?.[dia] || [], [work.ops, dia])
  const { conflicts = [], issues = [] } = analysis[dia] || {}
  const located = useMemo(() => locateTrains(ops), [ops])
  const unassigned = useMemo(() => trainsOf(effModel, dia).filter(train => !located.has(train.key)), [effModel, dia, located])
  const selected = ops.find(op => op.id === selectedId) || ops[0] || null
  const stablingConflicts = conflicts.filter(conflict => stations[conflict.station]?.tracks?.[conflict.track]?.kind === TRACK_KIND.stabling)
  const issuesByOp = useMemo(() => {
    const map = new Map()
    for (const issue of issues) map.set(issue.op, (map.get(issue.op) || 0) + 1)
    for (const conflict of conflicts) for (const owner of conflict.owners) map.set(owner, (map.get(owner) || 0) + 1)
    return map
  }, [issues, conflicts])
  const candidates = useMemo(() => (selected ? appendCandidates({ model: effModel, dia, ops, opId: selected.id }) : []), [effModel, dia, ops, selected])

  const updateItem = (index, patch) => {
    editOps(dia, list => list.map(op => (op.id === selected.id ? { ...op, items: op.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) } : op)))
  }
  const removeItem = index => {
    editOps(dia, list => list.map(op => (op.id === selected.id ? { ...op, items: op.items.filter((_, i) => i !== index) } : op)))
  }
  const addShuntAfter = index => {
    const item = selected.items[index]
    const train = item.t === "r" ? findTrain(effModel, dia, item.key) : null
    const station = train ? train.last.station : item.station
    const base = train ? train.end : (item.arr ?? 12 * 3600)
    const stabling = (stations[station]?.tracks || []).findIndex(track => track.kind === TRACK_KIND.stabling)
    const shunt = { t: "x", station, dep: base + 180, arr: base + 300, from: train ? (work.assign?.[dia]?.[train.key]?.[station] ?? null) : item.to, to: stabling === -1 ? null : stabling, num: "" }
    editOps(dia, list => list.map(op => (op.id === selected.id ? { ...op, items: [...op.items.slice(0, index + 1), shunt, ...op.items.slice(index + 1)] } : op)))
  }

  const issueList = issues.filter(issue => issue.op === selected?.id)

  const renderFlow = () => {
    if (!selected) return null
    const rows = []
    const tracksAt = station => stations[station]?.tracks || []
    let pos = null
    const first = selected.items[0]
    if (first?.t === "x") {
      rows.push(<div key="night-s" className="tr-flow-stay">前日から {stations[first.station]?.name} {tracksAt(first.station)[first.from]?.name || "（線未定）"} に留置</div>)
    } else if (first?.t === "r") {
      const train = findTrain(effModel, dia, first.key)
      const track = train ? work.assign?.[dia]?.[train.key]?.[train.first.station] : undefined
      if (train) rows.push(<div key="night-s" className="tr-flow-stay">前日から {stations[train.first.station]?.name} {track !== undefined ? `${tracksAt(train.first.station)[track]?.name}番線` : ""} に止めておく（出区なし）</div>)
    }
    selected.items.forEach((item, index) => {
      if (pos && index > 0) {
        const nextTime = item.t === "r" ? findTrain(effModel, dia, item.key)?.start : item.dep
        if (nextTime !== null && nextTime !== undefined && pos.since !== null) {
          const minutes = Math.round((nextTime - pos.since) / 60)
          const stable = tracksAt(pos.station)[pos.track]?.kind === TRACK_KIND.stabling
          rows.push(<div key={`stay${index}`} className={`tr-flow-stay ${stable ? "st" : ""}`}>{stable ? "留置" : "折返し"} {minutes} 分{pos.track !== null && pos.track !== undefined ? `（${tracksAt(pos.station)[pos.track]?.name || "?"}${stable ? "" : "番線"}）` : ""}</div>)
        }
      }
      if (item.t === "r") {
        const train = findTrain(effModel, dia, item.key)
        if (!train) {
          rows.push(<div key={`r${index}`} className="tr-flow-row bad">列車 {item.key} がダイヤにありません <button type="button" className="tr-btn sm" onClick={() => removeItem(index)}>消す</button></div>)
          return
        }
        const fromTrack = work.assign?.[dia]?.[train.key]?.[train.first.station]
        const toTrack = work.assign?.[dia]?.[train.key]?.[train.last.station]
        rows.push(
          <div key={`r${index}`} className="tr-flow-row train">
            <span className="tr-flow-kind">列車</span>
            <b>{train.label}</b>
            <span className="tr-flow-path">
              {stations[train.first.station]?.name} {clock(train.start, Boolean(train.start % 60))}
              <small>{fromTrack !== undefined ? `${tracksAt(train.first.station)[fromTrack]?.name}番線` : ""}</small>
              {" → "}
              {stations[train.last.station]?.name} {clock(train.end, Boolean(train.end % 60))}
              <small>{toTrack !== undefined ? `${tracksAt(train.last.station)[toTrack]?.name}番線` : ""}</small>
            </span>
            <span className="tr-spacer" />
            <span className="tr-flow-ops">
              <button type="button" className="tr-btn sm" onClick={() => addShuntAfter(index)} title="この列車の後ろに入換を足す">＋入換</button>
              {opTrains(selected).length > 1 && index < selected.items.length - 1 && (
                <button type="button" className="tr-btn sm" onClick={() => editOps(dia, null, { split: [selected.id, index] })}>ここで分ける</button>
              )}
              <button type="button" className="tr-btn sm" onClick={() => editOps(dia, null, { remove: [selected.id, item.key] })}>外す</button>
            </span>
          </div>,
        )
        pos = { station: train.last.station, track: toTrack, since: train.end }
        return
      }
      const prev = selected.items[index - 1]
      const next = selected.items[index + 1]
      const lockFrom = prev?.t === "r"
      const lockTo = next?.t === "r"
      const tracks = tracksAt(item.station)
      rows.push(
        <div key={`x${index}`} className={`tr-flow-row shunt ${item.dep === null || item.arr === null ? "warn" : ""}`}>
          <span className="tr-flow-kind x">{shuntKind(item, stations)}</span>
          <span className="tr-flow-st">{stations[item.station]?.name}</span>
          <label>発 <TimeInput value={item.dep} label="入換の発" onChange={value => updateItem(index, { dep: value })} /></label>
          <TrackSelect tracks={tracks} value={item.from} locked={lockFrom} label="出る線" onChange={value => updateItem(index, { from: value })} />
          <span>→</span>
          <label>着 <TimeInput value={item.arr} label="入換の着" onChange={value => updateItem(index, { arr: value })} /></label>
          <TrackSelect tracks={tracks} value={item.to} locked={lockTo} label="入る線" onChange={value => updateItem(index, { to: value })} />
          <input className="tr-input tr-num-text" value={item.num || ""} placeholder="回送番号" aria-label="回送番号" onChange={event => updateItem(index, { num: event.target.value })} />
          <button type="button" className="tr-x" aria-label="この入換を消す" onClick={() => removeItem(index)}>×</button>
        </div>,
      )
      pos = { station: item.station, track: item.to, since: item.arr }
    })
    const last = selected.items[selected.items.length - 1]
    if (pos) {
      const stable = tracksAt(pos.station)[pos.track]?.kind === TRACK_KIND.stabling
      rows.push(<div key="night-e" className="tr-flow-stay">翌日まで {stations[pos.station]?.name} {tracksAt(pos.station)[pos.track]?.name || "（線未定）"}{stable ? "" : "番線"} に{stable ? "留置" : "止めておく"}{last?.t === "r" && !stable ? "（入区なし）" : ""}</div>)
    }
    return rows
  }

  return (
    <main className="tr-work tr-ops">
      <section className="tr-card tr-work-main">
        <div className="tr-list-head">
          <div>
            <h2>運用・運番</h2>
            <p className="tr-sub">同じ駅で終着してから {3} 分以上あとに出る列車を、早い順につないで推測しました。留置線のある駅では出区・入区の入換も足しています。</p>
          </div>
          <span className="tr-spacer" />
          <DiaTabs diagrams={diagrams} value={dia} onChange={value => { setDia(value); setSelectedId(null) }} />
        </div>
        <div className="tr-filters">
          <span className="tr-pill prop">運用 {ops.length}</span>
          {unassigned.length > 0 && <span className="tr-pill warn">運用に入っていない列車 {unassigned.length}</span>}
          {stablingConflicts.length > 0 && <span className="tr-pill warn">留置線の容量オーバー {stablingConflicts.length}</span>}
          {issues.length > 0 && <span className="tr-pill warn">つながりの確認 {issues.length}</span>}
          <span className="tr-spacer" />
          <button type="button" className="tr-btn sm" onClick={() => onRenumber(dia)}>運番を振り直す（始発の早い順）</button>
          <button type="button" className="tr-btn sm" onClick={() => { if (window.confirm("このダイヤの運用を推測からやり直しますか？（手で直した運用・入換・番線の割り当ては消えます）")) onRebuild(dia, { reinfer: true }) }}>推測からやり直す</button>
        </div>
        <div className="tr-table-wrap">
          <table className="tr-table tr-op-table">
            <thead>
              <tr><th>運番</th><th>出る</th><th>入る</th><th>列車</th><th>入換</th><th>確認</th></tr>
            </thead>
            <tbody>
              {ops.map(op => {
                const summary = opSummary(effModel, dia, op, stations)
                const count = issuesByOp.get(op.id) || 0
                return (
                  <tr key={op.id} className={selected?.id === op.id ? "sel" : ""} onClick={() => { setSelectedId(op.id); setAppendChoice("") }}>
                    <td><b>{op.no}</b></td>
                    <td>{summary.from}</td>
                    <td>{summary.to}</td>
                    <td>{summary.trainCount} 本</td>
                    <td>{summary.shuntCount}</td>
                    <td>{count ? <span className="tr-pill warn">{count}</span> : <span className="tr-pill ok">OK</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {unassigned.length > 0 && (
          <div className="tr-unassigned">
            <h3>運用に入っていない列車</h3>
            <div className="tr-chips">
              {unassigned.map(train => (
                <span className="tr-chip-train" key={train.key}>
                  {train.label}
                  <small>{stations[train.first.station]?.name} {clock(train.start)} → {stations[train.last.station]?.name} {clock(train.end)}</small>
                  <button type="button" onClick={() => editOps(dia, null, { create: train.key })}>運用にする</button>
                </span>
              ))}
            </div>
          </div>
        )}
        {stablingConflicts.length > 0 && (
          <div className="tr-unassigned">
            <h3>留置線の容量オーバー</h3>
            <ul className="tr-issues">
              {stablingConflicts.map((conflict, index) => (
                <li key={index} className="bad">
                  <span className="tr-issue-title">{stations[conflict.station]?.name} {stations[conflict.station]?.tracks?.[conflict.track]?.name}（{stations[conflict.station]?.tracks?.[conflict.track]?.capacity || 1} 編成まで）{clock(conflict.start, true)}〜{clock(conflict.end, true)}</span>
                  <span className="tr-sub">駅の配線で留置線を足すか容量を増やす、または入換の入る線を変えてください。</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <aside className="tr-work-side">
        {selected ? (
          <section className="tr-card tr-panel">
            <div className="tr-detail-head">
              <label className="tr-op-no">運番 <input className="tr-input" value={selected.no} onChange={event => editOps(dia, list => list.map(op => (op.id === selected.id ? { ...op, no: event.target.value } : op)))} aria-label="運番" /></label>
              <span className="tr-spacer" />
              <button type="button" className="tr-btn sm" onClick={() => editOps(dia, null, { rebuild: selected.id })}>この運用の入換を作り直す</button>
            </div>
            {issueList.length > 0 && (
              <ul className="tr-issues">
                {issueList.map((issue, index) => <li key={index} className="warn"><span className="tr-sub">{issue.message}</span></li>)}
              </ul>
            )}
            <div className="tr-flow">{renderFlow()}</div>
            <div className="tr-append">
              <select className="tr-input" value={appendChoice} onChange={event => setAppendChoice(event.target.value)} aria-label="後ろにつなぐもの">
                <option value="">後ろにつなぐ運用・列車を選ぶ（{candidates.length} 件）</option>
                {candidates.map(candidate => <option key={candidate.opId || candidate.key} value={candidate.opId ? `o:${candidate.opId}` : `t:${candidate.key}`}>{candidate.label}</option>)}
              </select>
              <button
                type="button"
                className="tr-btn sm"
                disabled={!appendChoice}
                onClick={() => {
                  const [kind, value] = [appendChoice.slice(0, 1), appendChoice.slice(2)]
                  editOps(dia, null, { append: [selected.id, kind === "o" ? { opId: value } : { key: value }] })
                  setAppendChoice("")
                }}
              >
                つなぐ
              </button>
            </div>
            <p className="tr-sub">列車の側の番線は「番線の割り当て」に合わせて自動で入ります。分けたりつないだりすると、その運用の入換は作り直します（回送番号は引き継ぎます）。</p>
          </section>
        ) : (
          <section className="tr-card tr-panel"><p className="tr-sub">運用がありません。</p></section>
        )}
      </aside>
    </main>
  )
}
