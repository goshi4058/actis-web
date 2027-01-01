import { useMemo, useState } from "react"
import { NOTICE_TYPES, destinationOf } from "../../event/runState"

const REASONS = ["", "線路の点検", "車両の点検", "信号の確認", "列車の遅れ", "人の立ち入り", "トラブルの確認"]

// 通告を作る。種類・区間・列車・理由から本文を下書きし、書き直せる
function NoticeForm({ nextNo, stations, duties, unitWord, trains, busy, onSend, onClose }) {
  const [type, setType] = useState("slow")
  const [from, setFrom] = useState(stations[0] || "")
  const [to, setTo] = useState("")
  const [reason, setReason] = useState("")
  const [trainNo, setTrainNo] = useState("")
  const [title, setTitle] = useState("")
  const [edited, setEdited] = useState(null)
  const [mode, setMode] = useState("all")
  const [picked, setPicked] = useState({})

  const kind = NOTICE_TYPES.find(item => item.key === type)
  const draft = kind.body({
    section: from ? (to && to !== from ? `${from}〜${to}` : from) : "全線",
    trains: trainNo || "（列車番号）",
    reason: reason ? `${reason}のため、` : "",
  })
  const body = edited ?? draft
  const holders = duties.filter(duty => duty.uid)
  const targets = useMemo(() => {
    if (mode === "pick") return holders.filter(duty => picked[duty.rosterId])
    if (mode === "train") return holders.filter(duty => duty.legs.some(leg => leg.train.trainNo === trainNo))
    return holders
  }, [mode, holders, picked, trainNo])
  const people = new Set(targets.map(duty => duty.uid)).size
  const change = setter => event => { setter(event.target.value); setEdited(null) }

  const submit = event => {
    event.preventDefault()
    onSend({ no: nextNo, type, title: type === "free" ? title.trim() : "", body: body.trim(), to: mode === "all" ? null : Object.fromEntries(targets.map(duty => [duty.rosterId, true])) })
  }

  return (
    <form className="ax-card event-card desk-form" onSubmit={submit}>
      <div className="ax-card-head"><h2>通告を出す</h2><span className="sub">第{nextNo}号</span></div>
      <div className="ax-card-body event-control">
        <div className="desk-types" role="radiogroup" aria-label="種類">
          {NOTICE_TYPES.map(item => (
            <button type="button" role="radio" aria-checked={type === item.key} key={item.key} className={type === item.key ? "on" : ""} onClick={() => { setType(item.key); setEdited(null); if (item.trains && mode === "all") setMode("train"); if (!item.trains && mode === "train") setMode("all") }}>{item.label}</button>
          ))}
        </div>
        {type !== "free" && (
          <div className="event-form">
            {kind.trains && (
              <label className="event-form-field">列車
                <select value={trainNo} onChange={change(setTrainNo)} required>
                  <option value="">選んでください</option>
                  {trains.map(item => <option key={item.key} value={item.train.trainNo}>{item.train.trainNo} {destinationOf(item.train)}ゆき</option>)}
                </select>
              </label>
            )}
            {type !== "cancel" && (
              <label className="event-form-field">{kind.trains ? "駅" : "区間（ここから）"}
                <select value={from} onChange={change(setFrom)}>{!kind.trains && <option value="">全線</option>}{stations.map(name => <option key={name}>{name}</option>)}</select>
              </label>
            )}
            {kind.section && from && (
              <label className="event-form-field">区間（ここまで）
                <select value={to} onChange={change(setTo)}><option value="">（この駅だけ）</option>{stations.map(name => <option key={name}>{name}</option>)}</select>
              </label>
            )}
            {type !== "resume" && (
              <label className="event-form-field">理由
                <select value={reason} onChange={change(setReason)}>{REASONS.map(item => <option key={item} value={item}>{item || "書かない"}</option>)}</select>
              </label>
            )}
          </div>
        )}
        {type === "free" && (
          <label className="event-form-field">見出し（空欄なら「連絡」）
            <input maxLength="20" value={title} placeholder="連絡" onChange={event => setTitle(event.target.value)} />
          </label>
        )}
        <label className="event-form-field">本文
          <textarea rows="3" maxLength="500" required value={body} onChange={event => setEdited(event.target.value)} />
        </label>
        <fieldset className="event-modes three">
          <legend>送る相手</legend>
          {[["all", "全員", "担当のある人すべて"], ["train", "この列車の担当", trainNo ? `${trainNo} に乗務する人` : "列車を選んだときに使えます"], ["pick", `${unitWord}を選ぶ`, "下で選びます"]].map(([key, label, note]) => (
            <label key={key}><input type="radio" name="notice-to" checked={mode === key} disabled={key === "train" && !kind.trains} onChange={() => setMode(key)} /><span><b>{label}</b><small>{note}</small></span></label>
          ))}
        </fieldset>
        {mode === "pick" && (
          <div className="desk-pick">
            {holders.map(duty => <label className="event-check" key={duty.rosterId}><input type="checkbox" checked={Boolean(picked[duty.rosterId])} onChange={event => setPicked({ ...picked, [duty.rosterId]: event.target.checked })} />{duty.rosterName}（{duty.name}）</label>)}
          </div>
        )}
        <div className="event-row">
          <button type="submit" className="ax-btn primary event-start" disabled={busy || !body.trim() || (mode !== "all" && !targets.length)}>{people ? `${people}人に第${nextNo}号を送る` : `第${nextNo}号を送る`}</button>
          <button type="button" className="ax-btn" onClick={onClose}>やめる</button>
        </div>
      </div>
    </form>
  )
}

export default NoticeForm
