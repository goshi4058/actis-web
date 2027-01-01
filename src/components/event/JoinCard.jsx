import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { useEvent } from "../../context/EventContext"
import { eventPath } from "../../context/ShareContext"
import { useAuthUser } from "../shell/useAuthUser.js"
import { alignToWindow, daySec, formatDia, toTimeValue } from "../../event/eventClock"
import { fitsTime, listOf, methodsOf } from "../../event/assign"
import { chooseRoster, releaseRoster, submitApplication, withdrawApplication } from "../../event/eventStore"
import { rememberReturnPath } from "../../utils/returnPath"

export const ROLES = { crew: "乗務員", dispatcher: "指令", either: "どちらでも" }

export function rosterTime(roster) {
  return roster.start === null ? "時刻なし" : `${formatDia(roster.start, false)}〜${formatDia(roster.end, false)}`
}

export function availableText(item) {
  const from = item.from ?? null
  const until = item.until ?? null
  if (from === null && until === null) return "最初から最後まで"
  return `${from === null ? "最初" : formatDia(from, false)}から${until === null ? "最後" : formatDia(until, false)}まで`
}

export function formatCloseAt(value) {
  return new Date(value).toLocaleString("ja-JP", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })
}

function JoinForm({ meta, methods, rosters, initial, busy, onSubmit, onCancel }) {
  const [form, setForm] = useState(() => ({
    name: initial?.name || "",
    role: initial?.role || "crew",
    from: initial?.from != null ? toTimeValue(initial.from).slice(0, 5) : "",
    until: initial?.until != null ? toTimeValue(initial.until).slice(0, 5) : "",
    wishes: [0, 1, 2].map(index => listOf(initial?.wishes)[index] || ""),
    roblox: initial?.roblox || "",
    discord: initial?.discord || "",
    note: initial?.note || "",
  }))
  const change = (key, value) => setForm(current => ({ ...current, [key]: value }))
  const time = value => (value ? alignToWindow(daySec(value), meta) : null)

  const submit = event => {
    event.preventDefault()
    const result = { name: form.name.trim(), role: form.role }
    for (const key of ["roblox", "discord", "note"]) if (form[key].trim()) result[key] = form[key].trim()
    if (methods.apply) {
      if (form.from) result.from = time(form.from)
      if (form.until) result.until = time(form.until)
      // 空欄と同じ行路の重なりを詰める
      result.wishes = [...new Set(form.wishes.filter(Boolean))]
    }
    onSubmit(result)
  }

  return (
    <form className="event-form" onSubmit={submit}>
      <label className="event-form-field">
        表示名
        <input value={form.name} maxLength={30} required onChange={event => change("name", event.target.value)} />
      </label>
      <label className="event-form-field">
        希望の役割
        <select value={form.role} onChange={event => change("role", event.target.value)}>
          {Object.entries(ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {methods.apply && (
        <>
          <label className="event-form-field">
            途中から参加する場合の時刻（ダイヤの時刻）
            <input type="time" value={form.from} onChange={event => change("from", event.target.value)} />
          </label>
          <label className="event-form-field">
            途中で抜ける場合の時刻（ダイヤの時刻）
            <input type="time" value={form.until} onChange={event => change("until", event.target.value)} />
          </label>
          {form.role !== "dispatcher" && rosters.length > 0 && (
            <div className="event-wishes wide">
              {form.wishes.map((wish, index) => (
                <label className="event-form-field" key={index}>
                  第{index + 1}希望
                  <select value={wish} onChange={event => change("wishes", form.wishes.map((old, i) => (i === index ? event.target.value : old)))}>
                    <option value="">{index === 0 ? "おまかせ" : "なし"}</option>
                    {rosters.map(roster => <option key={roster.id} value={roster.id}>{roster.name}（{rosterTime(roster)}）</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}
        </>
      )}
      <label className="event-form-field">
        Robloxの名前（任意）
        <input value={form.roblox} maxLength={40} onChange={event => change("roblox", event.target.value)} />
      </label>
      <label className="event-form-field">
        Discordの名前（任意）
        <input value={form.discord} maxLength={40} onChange={event => change("discord", event.target.value)} />
      </label>
      <label className="event-form-field wide">
        ひとこと（任意）
        <textarea value={form.note} maxLength={300} rows={2} onChange={event => change("note", event.target.value)} />
      </label>
      <p className="event-hint wide">申請の内容を見られるのは、主催者と指令だけです。担当が決まると、表示名がほかの参加者にも見えます。</p>
      <div className="event-row wide">
        <button type="submit" className="ax-btn primary" disabled={busy || !form.name.trim()}>{initial ? "変更を送る" : "参加を申請する"}</button>
        {onCancel && <button type="button" className="ax-btn" onClick={onCancel}>やめる</button>}
      </div>
    </form>
  )
}

// 空いている行路を参加者が選ぶ
function ChooseList({ rosters, assignments, uid, application, busy, onChoose }) {
  return (
    <ul className="event-rosters">
      {rosters.map(roster => {
        const holder = assignments[roster.id]
        return (
          <li key={roster.id}>
            <span><b>{roster.name}</b><small>{rosterTime(roster)} / {roster.trainCount}本{fitsTime(roster, application) ? "" : " / 参加できる時間の外"}</small></span>
            {!holder ? <button type="button" className="ax-btn" disabled={busy} onClick={() => onChoose(roster)}>選ぶ</button>
              : <small>{holder.uid === uid ? "あなたの担当" : holder.name}</small>}
          </li>
        )
      })}
    </ul>
  )
}

// 参加する人の画面: 申請・申請の状態・自分の担当
function JoinCard({ people, rosters, unitWord }) {
  const { eventId, meta, clock, isOwner, isDispatcher } = useEvent()
  const { user, authChecked } = useAuthUser()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const methods = methodsOf(meta)
  const uid = user?.uid || ""
  const { mine, joined, assignments } = people
  const myRosters = useMemo(() => Object.entries(assignments)
    .filter(([, item]) => item?.uid === uid)
    .map(([id, item]) => rosters.find(roster => roster.id === id) || { id, name: item.rosterName, missing: true }), [assignments, rosters, uid])

  if (!authChecked || (user && mine === undefined)) return null

  const recruit = meta.recruit || {}
  const closed = !recruit.open || (recruit.closeAt && recruit.closeAt <= Date.now()) || clock.state === "ended"

  const run = async action => {
    setBusy(true)
    setError("")
    try {
      await action()
      setEditing(false)
    } catch (err) {
      console.error("Event join error:", err)
      setError(/permission/i.test(`${err.code} ${err.message}`)
        ? "受け付けられませんでした。受付が終わったか、ほかの人が先に選んだ可能性があります。"
        : `送れませんでした: ${err.message}`)
    } finally {
      setBusy(false)
    }
  }
  const submit = form => run(() => submitApplication({ eventId, meta, uid, form, previous: mine }))
  const withdraw = () => {
    if (window.confirm("参加を辞退しますか？\n担当があれば空きに戻ります。")) {
      run(() => withdrawApplication({ eventId, uid, application: mine, rosterIds: myRosters.map(roster => roster.id) }))
    }
  }
  const choose = roster => run(() => chooseRoster({ eventId, uid, name: mine.name, roster, previousIds: myRosters.map(item => item.id) }))
  const release = roster => run(() => releaseRoster({ eventId, uid, rosterId: roster.id }))

  let body
  if (!user) {
    body = closed ? <p className="event-hint">参加の受付は行っていません。発車標などはこのまま見られます。</p> : (
      <div className="event-row">
        <Link className="ax-btn primary" to="/login" onClick={() => rememberReturnPath(eventPath(eventId))}>ログインして参加を申請</Link>
        <span className="event-hint">見るだけならログインはいりません。</span>
      </div>
    )
  } else if (isOwner && !joined && !closed && !editing) {
    // 主催者は管理が主なので、自分も乗務するときだけフォームを開く
    body = <button type="button" className="ax-btn" onClick={() => setEditing(true)}>自分も参加する</button>
  } else if (editing || (!joined && !closed)) {
    body = (
      <JoinForm
        key={joined ? mine.updatedAt : "new"}
        meta={meta}
        methods={methods}
        rosters={rosters}
        initial={joined ? mine : null}
        busy={busy}
        onSubmit={submit}
        onCancel={joined || isOwner ? () => setEditing(false) : null}
      />
    )
  } else if (!joined) {
    body = <p className="event-hint">参加の受付は行っていません。</p>
  } else {
    body = (
      <div className="event-control">
        <div>
          <p className="event-join-state">{myRosters.length || isDispatcher ? "担当が決まりました" : "申請を受け付けました"}</p>
          {isDispatcher && <p className="event-hint">あなたは指令です。</p>}
          {!myRosters.length && !isDispatcher && (
            <p className="event-hint">{methods.choose && !closed ? `下から${unitWord}を選んでください。` : "担当が決まると、サイトの右下でお知らせします。"}</p>
          )}
        </div>
        {myRosters.map(roster => (
          <div className="event-mine" key={roster.id}>
            <span><b>{roster.name}</b><small>{roster.missing ? "この担当は今のダイヤにありません。主催者に確認してください" : `${rosterTime(roster)} / ${roster.trainCount}本 / ${roster.startStation}から`}</small></span>
            {!roster.missing && <Link className="ax-btn primary" to={eventPath(eventId, "/crew")}>乗務員画面を開く</Link>}
            {!roster.missing && <Link className="ax-btn" to={`${eventPath(eventId, "/staff")}?roster=${encodeURIComponent(roster.id)}`}>スタフを開く</Link>}
            {methods.choose && !closed && <button type="button" className="ax-btn" disabled={busy} onClick={() => release(roster)}>選び直す</button>}
          </div>
        ))}
        {methods.choose && !closed && mine.role !== "dispatcher" && !myRosters.length && (
          <ChooseList rosters={rosters} assignments={assignments} uid={uid} application={mine} busy={busy} onChoose={choose} />
        )}
        <div className="event-row">
          {!closed && <button type="button" className="ax-btn" disabled={busy} onClick={() => setEditing(true)}>申請の内容を変える</button>}
          <button type="button" className="ax-btn event-danger" disabled={busy} onClick={withdraw}>辞退する</button>
        </div>
      </div>
    )
  }

  return (
    <section className="ax-card event-card" id="join">
      <div className="ax-card-head">
        <h2>参加</h2>
        {!closed && recruit.closeAt && <span className="sub">{formatCloseAt(recruit.closeAt)} 締切</span>}
      </div>
      <div className="ax-card-body">
        {error && <p className="event-error" role="alert">{error}</p>}
        {body}
      </div>
    </section>
  )
}

export default JoinCard
