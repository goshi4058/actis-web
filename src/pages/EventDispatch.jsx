import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { eventPath, useShare } from "../context/ShareContext"
import { useDiaSec } from "../context/EventContext"
import PageHead from "../components/shell/PageHead.jsx"
import HoldButton from "../components/event/HoldButton.jsx"
import NoticeForm from "../components/event/NoticeForm.jsx"
import { formatDia, formatSpan } from "../event/eventClock"
import { clearAlarms, confirmStop, raiseAlarm, remindNotice, reportDelay, sendNotice, setCancelled, setReportDone } from "../event/deskStore"
import { useEventRun } from "../event/useDesk"
import { alarmTargets, delayMinutes, destinationOf, isNoticeFor, noticeLabel, positionOf, timelineOf, trainKeyOf, typeOf } from "../event/runState"
import "../components/event/crew.css"
import "../components/event/desk.css"

const hm = sec => formatDia(sec, false)
const CLEAR_TEXT = "防護無線は解除しました。前方を確認し、安全を確かめて運転を再開してください。"

function statusOf(item) {
  const minutes = delayMinutes(item.delay)
  if (item.cancelled) return { text: "運休", tone: "off" }
  const late = minutes > 0 ? `${minutes}分遅れ${item.reported ? "" : "の見込み"}` : "定時"
  if (item.position.phase === "before") return { text: minutes > 0 ? late : "発車前", tone: minutes > 0 ? "late" : "off" }
  return { text: late, tone: minutes > 0 ? "late" : "ok" }
}

// 駅を横に並べて、走っている列車を置く
function PositionMap({ line, items }) {
  const stations = line.stations || []
  const count = stations.length
  const at = (item, index) => {
    const stop = item.line[index]
    const raw = Number(item.train.stations[stop.index]?.rawIndex)
    const index2 = Number.isInteger(raw) ? (item.train.direction === "Nobori" ? count - 1 - raw : raw) : stations.findIndex(station => station.name === stop.name)
    return Math.min(count - 1, Math.max(0, index2))
  }
  const placed = items.map(item => {
    const from = at(item, item.position.at)
    const x = item.position.to === null ? from : from + (at(item, item.position.to) - from) * item.position.progress
    return { ...item, x }
  })
  const row = direction => placed.filter(item => item.train.direction === direction)
  const left = x => `${((x + 0.5) / count) * 100}%`
  return (
    <div className="desk-map" style={{ "--count": count }}>
      {["Kudari", "Nobori"].map(direction => (
        <div className={`desk-map-row is-${direction}`} key={direction}>
          {row(direction).map(item => (
            <span key={item.key} className={delayMinutes(item.delay) > 0 ? "is-late" : ""} style={{ left: left(item.x) }}>
              {direction === "Nobori" && "← "}{item.train.trainNo}{direction === "Kudari" && " →"}{delayMinutes(item.delay) > 0 && <small>+{delayMinutes(item.delay)}分</small>}
            </span>
          ))}
        </div>
      ))}
      <div className="desk-map-line">{stations.map((station, index) => <i key={index}>{station.name}</i>)}</div>
    </div>
  )
}

function AlarmPanel({ run, sec, alarms, busy, act }) {
  const { desk, duties, delays, eventId, uid, name } = run
  const [checks, setChecks] = useState({})
  const [text, setText] = useState(CLEAR_TEXT)
  const first = alarms[0]
  const who = { uid, name }
  // 発報のときに走っていた列車の担当者と、そのあと乗務に入った人
  const targets = new Map(alarmTargets(duties.filter(duty => duty.uid), first.diaSec, delays).map(item => [item.uid, item]))
  const stopOf = target => alarms.every(alarm => desk.stops[alarm.id]?.[target.uid]) ? desk.stops[first.id][target.uid] : null
  const rows = [...targets.values()]
  const stopped = rows.filter(stopOf).length

  return (
    <section className="ax-card event-card desk-alarm" role="alert">
      <header>
        <div>
          <p>防護無線 発報中{alarms.length > 1 ? `（${alarms.length}件）` : ""}</p>
          <h2>{first.trainNo ? `${first.trainNo}　${first.place || ""}` : "指令から全列車に停止の指示"}</h2>
          <p>{first.name}が {formatDia(first.diaSec)} に発報。全列車に停止の指示が出ています。</p>
        </div>
        <p>発報から<b>{formatSpanSeconds((sec ?? first.diaSec) - first.diaSec)}</b></p>
      </header>
      <div className="ax-card-body event-control">
        <h3>停止の確認 <small>運転中の{rows.length}本のうち {stopped}本が停止</small></h3>
        <div className="ax-table-wrap"><table className="ax-table">
          <thead><tr><th>列車</th><th>乗務員</th><th>場所</th><th>状態</th><th /></tr></thead>
          <tbody>
            {rows.map(item => {
              const stop = stopOf(item)
              return (
                <tr key={item.uid}>
                  <td><b>{item.leg.train.trainNo}</b></td>
                  <td>{item.name}（{item.rosterName}）</td>
                  <td>{item.place}</td>
                  <td className={stop ? "desk-ok" : "desk-wait"}>{stop ? `停止 ${formatDia(stop.diaSec)}${stop.by !== item.uid ? "（指令が確認）" : ""}` : "返答がありません"}</td>
                  <td>{!stop && <button type="button" className="ax-btn sm" disabled={busy} onClick={() => act(() => Promise.all(alarms.map(alarm => confirmStop({ eventId, alarmId: alarm.id, uid: item.uid, name: item.name, by: uid, diaSec: sec }))))}>停止済みにする</button>}</td>
                </tr>
              )
            })}
            {!rows.length && <tr><td colSpan="5">発報のときに走っていた列車はありません。</td></tr>}
          </tbody>
        </table></div>
        <p className="event-hint">VC で停止を確認できたときは、指令が「停止済みにする」を押せます。</p>
        <h3>解除して運転を再開</h3>
        {[["stop", "全列車の停止を確認した"], ["reason", "発報した理由を確認した"]].map(([key, label]) => (
          <label className="event-check" key={key}><input type="checkbox" checked={Boolean(checks[key])} onChange={event => setChecks({ ...checks, [key]: event.target.checked })} />{label}</label>
        ))}
        <label className="event-form-field">解除と同時に全員へ送る通告
          <textarea rows="2" maxLength="500" value={text} onChange={event => setText(event.target.value)} />
        </label>
        <div className="event-row">
          <button
            type="button"
            className="ax-btn primary event-start"
            disabled={busy || !checks.stop || !checks.reason}
            onClick={() => act(() => clearAlarms({ eventId, who, alarmIds: alarms.map(alarm => alarm.id), notice: text.trim() ? { no: nextNumber(desk.notices), type: "resume", body: text.trim() } : null, diaSec: sec }), "防護無線を解除しました")}
          >
            解除して再開を伝える
          </button>
          {!(checks.stop && checks.reason) && <span className="event-hint">2つとも確認すると押せます。</span>}
        </div>
      </div>
    </section>
  )
}

const nextNumber = notices => notices.reduce((max, notice) => Math.max(max, Number(notice.no) || 0), 0) + 1
const formatSpanSeconds = sec => `${Math.floor(Math.max(0, sec) / 60)}分${String(Math.max(0, sec) % 60).padStart(2, "0")}秒`

function EventDispatch() {
  const run = useEventRun()
  const { data } = useShare()
  const sec = useDiaSec()
  const { eventId, meta, clock, canControl, unitWord, uid, name, desk, trains, delays, duties } = run
  const [form, setForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [allReports, setAllReports] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const lines = useMemo(() => Object.values(data?.lines || {}).filter(line => line?.stations?.length), [data])
  const stations = useMemo(() => [...new Set(lines.flatMap(line => line.stations.map(station => station.name)).filter(Boolean))], [lines])
  const base = useMemo(() => trains.map(train => ({ key: trainKeyOf(train), train, line: timelineOf(train, meta) })).filter(item => item.line.length > 1).sort((a, b) => a.line[0].dep - b.line[0].dep), [trains, meta])
  const holderOf = useMemo(() => {
    const map = new Map()
    duties.forEach(duty => duty.legs.filter(leg => !leg.deadhead).forEach(leg => {
      if (!map.has(leg.key)) map.set(leg.key, [])
      map.get(leg.key).push(duty)
    }))
    return map
  }, [duties])

  if (!canControl) return <div className="ax-empty">指令画面は、主催者と指令だけが使えます。</div>
  if (!meta || !clock || sec === null) return <div className="ax-empty">読み込み中…</div>

  const who = { uid, name }
  const act = async (action, done = "") => {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await action()
      setMessage(done)
      return true
    } catch (err) {
      console.error("Dispatch error:", err)
      setError(`できませんでした: ${err.message}`)
      return false
    } finally {
      setBusy(false)
    }
  }
  const items = base.map(item => {
    const state = delays.get(item.key) || { sec: 0 }
    return { ...item, delay: state.sec, reported: state.reported, cancelled: state.cancelled, position: positionOf(item.line, sec, state) }
  })
  const running = items.filter(item => !item.cancelled && ["run", "stop"].includes(item.position.phase))
  const waiting = items.filter(item => item.position.phase === "before")
  const done = items.filter(item => item.position.phase === "done" || (item.cancelled && item.position.phase !== "before"))
  const shown = [...running, ...waiting, ...(showDone ? done : [])]

  const alarms = desk.alarms.filter(item => !item.cleared)
  const holders = duties.filter(duty => duty.uid)
  // 通告ごとの受領（同じ人が2つの行路を持っていても1人）
  const targetsOf = notice => [...new Map(holders.filter(duty => isNoticeFor(notice, [duty.rosterId])).map(duty => [duty.uid, duty.name])).entries()]
  const pending = desk.notices.map(notice => ({ ...notice, targets: targetsOf(notice) })).filter(notice => notice.targets.some(([id]) => !desk.acks[notice.id]?.[id]))
  const history = [...desk.reports].reverse()
  // 到着・出発は数が多いので、「すべて見る」のときだけ
  const reports = allReports ? history : history.filter(report => report.type !== "arr" && report.type !== "dep")
  const open = reports.filter(report => report.type === "delay" && !report.done)

  return (
    <div className="desk">
      <PageHead
        title="指令画面"
        description={`${meta.title} / 乗務員 ${new Set(holders.map(duty => duty.uid)).size}人`}
        actions={<button type="button" className="ax-btn primary" onClick={() => setForm(true)}>通告を出す</button>}
      />
      {error && <p className="event-error" role="alert">{error}</p>}
      <p className="event-hint" role="status">{message}</p>

      {alarms.length > 0 && <AlarmPanel key={alarms.map(item => item.id).join()} run={run} sec={sec} alarms={alarms} busy={busy} act={act} />}

      {form && (
        <NoticeForm
          nextNo={nextNumber(desk.notices)}
          stations={stations}
          duties={duties}
          unitWord={unitWord}
          trains={base}
          busy={busy}
          onClose={() => setForm(false)}
          onSend={async notice => { if (await act(() => sendNotice({ eventId, who, diaSec: sec, ...notice }), `第${notice.no}号を送りました`)) setForm(false) }}
        />
      )}

      <section className="ax-card event-card">
        <div className="ax-card-head"><h2>列車の位置</h2><span className="sub">ダイヤと報告からの推定　<Link to={eventPath(eventId, "/tid")} target="_blank" rel="noreferrer">TIDを別のタブで開く</Link></span></div>
        <div className="ax-card-body desk-maps">
          {lines.map((line, index) => <PositionMap key={index} line={line} items={running.filter(item => !item.train.lineId || !line.id || lines.length === 1 || item.train.lineId === line.id)} />)}
          {!running.length && <p className="event-hint">{clock.state === "running" ? "走っている列車はありません。" : "運転を開始すると、走っている列車が出ます。"}</p>}
        </div>
      </section>

      <div className="desk-columns">
        <section className="ax-card event-card">
          <div className="ax-card-head"><h2>列車</h2><span className="sub">運転中 {running.length}本 / このあと {waiting.length}本</span></div>
          <div className="ax-table-wrap"><table className="ax-table desk-trains">
            <thead><tr><th>列車</th><th>種別・行先</th><th>運用</th><th>乗務員</th><th>次の駅</th><th>状態</th><th>遅れ</th><th /></tr></thead>
            <tbody>
              {shown.map(item => {
                const state = statusOf(item)
                const next = item.position.next >= 0 ? item.line[item.position.next] : null
                const crew = holderOf.get(item.key) || []
                return (
                  <tr key={item.key} className={item.cancelled ? "is-cancelled" : ""}>
                    <td><b>{item.train.trainNo}</b></td>
                    <td>{typeOf(item.train)} {destinationOf(item.train)}</td>
                    <td>{item.train.unyo || "—"}</td>
                    <td>{crew.length ? crew.map(duty => `${duty.name || "担当なし"}（${duty.rosterName}）`).join("・") : <span className="desk-wait">{unitWord}なし</span>}</td>
                    <td>{next ? `${next.name} ${hm(item.position.leaving ? next.dep : next.arr)}${item.position.leaving ? "発" : ""}${delayMinutes(item.delay) > 0 ? ` → ${hm((item.position.leaving ? next.dep : next.arr) + item.delay)}` : ""}` : "—"}</td>
                    <td><span className={`desk-tag is-${state.tone}`}>{state.text}</span></td>
                    <td>
                      <select
                        aria-label={`${item.train.trainNo} の遅れ`}
                        value={item.reported ? delayMinutes(item.delay) : ""}
                        disabled={busy || item.cancelled}
                        onChange={event => { const minutes = Number(event.target.value); act(() => reportDelay({ eventId, who, train: item.train, trainKey: item.key, sec: minutes * 60, diaSec: sec }), `${item.train.trainNo} を${minutes ? `${minutes}分遅れ` : "定時"}にしました`) }}
                      >
                        {!item.reported && <option value="">報告なし</option>}
                        {[...new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 30, delayMinutes(item.delay)])].sort((a, b) => a - b).map(minutes => <option key={minutes} value={minutes}>{minutes ? `${minutes}分` : "定時"}</option>)}
                      </select>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ax-btn sm"
                        disabled={busy}
                        onClick={() => { if (item.cancelled || window.confirm(`${item.train.trainNo} を運休にしますか？\n発車標に「運休」と出ます。乗務員への通告は別に送ってください。`)) act(() => setCancelled({ eventId, who, train: item.train, trainKey: item.key, on: !item.cancelled, diaSec: sec }), item.cancelled ? `${item.train.trainNo} の運休を取り消しました` : `${item.train.trainNo} を運休にしました`) }}
                      >
                        {item.cancelled ? "運休を取り消す" : "運休"}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
          {done.length > 0 && <button type="button" className="ax-btn ghost desk-more" onClick={() => setShowDone(!showDone)}>{showDone ? "終わった列車を隠す" : `終わった列車も出す（${done.length}本）`}</button>}
        </section>

        <div>
          <section className="ax-card event-card">
            <div className="ax-card-head"><h2>受領の確認</h2><span className="sub">{pending.length ? `未受領のある通告 ${pending.length}件` : "すべて受領済み"}</span></div>
            <ul className="event-list desk-list">
              {[...pending].reverse().map(notice => (
                <li key={notice.id}>
                  <div>
                    <p><b>第{notice.no}号 {noticeLabel(notice.type)}</b> <small>{hm(notice.diaSec)}</small></p>
                    <p>{notice.body}</p>
                    <p>{notice.targets.map(([id, person]) => desk.acks[notice.id]?.[id] ? <span className="desk-ok" key={id}>{person} 受領</span> : <span className="desk-wait" key={id}>{person} 未受領</span>)}</p>
                    <button type="button" className="ax-btn sm" disabled={busy} onClick={() => act(() => remindNotice(eventId, notice.id), "もう一度知らせました")}>もう一度知らせる</button>
                  </div>
                </li>
              ))}
              {!pending.length && <li><small className="event-hint">{desk.notices.length ? `これまでに${desk.notices.length}件の通告を出しました。` : "通告はまだありません。"}</small></li>}
            </ul>
          </section>

          <section className="ax-card event-card">
            <div className="ax-card-head"><h2>乗務員からの報告</h2><span className="sub">{open.length ? `未確認 ${open.length}件` : ""}</span></div>
            <ul className="event-list desk-list">
              {(allReports ? history : reports.slice(0, 6)).map(report => (
                <li key={report.id}>
                  <div><p><b>{report.text}</b> <small>{hm(report.diaSec)} {report.name}</small></p></div>
                  {report.type === "delay" && !report.done && <button type="button" className="ax-btn sm" disabled={busy} onClick={() => act(() => setReportDone(eventId, report.id))}>了解</button>}
                </li>
              ))}
              {!reports.length && <li><small className="event-hint">報告はまだありません。</small></li>}
            </ul>
            {history.length > Math.min(6, reports.length) || allReports ? <button type="button" className="ax-btn ghost desk-more" onClick={() => setAllReports(!allReports)}>{allReports ? "新しいものだけ" : `到着・出発も含めてすべて見る（${history.length}件）`}</button> : null}
          </section>

          <section className="ax-card event-card">
            <div className="ax-card-head"><h2>緊急停止</h2></div>
            <div className="ax-card-body event-control">
              <HoldButton className="desk-stop" disabled={busy || clock.state !== "running" || alarms.length > 0} onHold={() => act(() => raiseAlarm({ eventId, who, diaSec: sec, stopped: false }), "全列車に停止の指示を出しました")}>
                <b>全列車を止める</b><small>2秒長押し</small>
              </HoldButton>
              <p className="event-hint">乗務員全員の画面に、防護無線と同じ停止の表示と警報音が出ます。終了まで {formatSpan(Math.max(0, meta.diaEnd - sec))}。</p>
              <Link to={eventPath(eventId)}>時計の操作・担当の割り当ては運転会のページへ</Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default EventDispatch
