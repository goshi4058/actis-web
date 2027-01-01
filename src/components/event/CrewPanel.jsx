import { useMemo, useState } from "react"
import { useEvent } from "../../context/EventContext"
import { fitsTime, isActive, methodsOf, proposeAssignments, sortApplications } from "../../event/assign"
import { saveAssignments, setDispatcher, writeMethods, writeRecruit } from "../../event/eventStore"
import MethodsField from "./MethodsField.jsx"
import { ROLES, availableText, rosterTime } from "./JoinCard.jsx"

// ミリ秒 → <input type="datetime-local"> の値（端末の時刻）
function toLocalInput(value) {
  if (!value) return ""
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// 主催者・指令の画面: 受付の設定、行路の担当、申請の一覧
function CrewPanel({ people, rosters, unitWord }) {
  const { eventId, meta, isOwner } = useEvent()
  const { applications, assignments, dispatchers } = people
  // 確定前の変更だけを持つ { 行路ID: uid（空は担当なし） }。ほかの行路は届いた最新のまま
  const [draft, setDraft] = useState({})
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const methods = methodsOf(meta)
  const recruit = meta.recruit || { open: false }
  const list = useMemo(() => sortApplications(applications), [applications])
  const active = list.filter(isActive)
  const nameOf = uid => applications[uid]?.name || Object.values(assignments).find(item => item?.uid === uid)?.name || "名前なし"
  const holderOf = id => (id in draft ? draft[id] : assignments[id]?.uid || "")
  const changes = rosters.filter(roster => roster.id in draft && draft[roster.id] !== (assignments[roster.id]?.uid || ""))
  const orphans = Object.entries(assignments).filter(([id]) => !rosters.some(roster => roster.id === id))
  const editable = methods.assign || methods.apply
  const emptyCount = rosters.filter(roster => !holderOf(roster.id)).length

  const run = async (action, done = "") => {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await action()
      setMessage(done)
      return true
    } catch (err) {
      console.error("Event crew error:", err)
      setError(`変更できませんでした: ${err.message}`)
      return false
    } finally {
      setBusy(false)
    }
  }
  const propose = () => {
    const decided = Object.fromEntries(rosters.filter(roster => holderOf(roster.id)).map(roster => [roster.id, { uid: holderOf(roster.id) }]))
    const plan = proposeAssignments(rosters, applications, decided)
    const count = Object.keys(plan).length
    setDraft({ ...draft, ...plan })
    setMessage(count ? `${count}${unitWord}の案を入れました。確かめてから確定してください。` : "新しく割り当てられる人がいませんでした。")
  }
  const save = async () => {
    const saved = await run(
      () => saveAssignments(eventId, changes.map(roster => ({ roster, uid: draft[roster.id], name: nameOf(draft[roster.id]) }))),
      "担当を確定しました。担当の人にはお知らせが出ます。"
    )
    if (saved) setDraft({})
  }
  const clear = roster => {
    if (window.confirm(`${roster.name} の担当を外しますか？`)) run(() => saveAssignments(eventId, [{ roster, uid: "" }]), "担当を外しました")
  }
  const rostersOf = uid => rosters.filter(roster => holderOf(roster.id) === uid)
  const optionText = (person, roster) => {
    const wish = person.wishes.indexOf(roster.id)
    const other = rostersOf(person.uid).filter(item => item.id !== roster.id)
    return [
      person.name,
      wish >= 0 ? `第${wish + 1}希望` : "",
      fitsTime(roster, person) ? "" : "時間外",
      other.length ? `${other.map(item => item.name).join("・")}を担当` : "",
    ].filter(Boolean).join(" / ")
  }

  return (
    <section className="ax-card event-card" id="crew">
      <div className="ax-card-head">
        <h2>参加者と{unitWord}</h2>
        <span className="sub">申請 {active.length}人 / {rosters.length}{unitWord}{emptyCount ? `（空き ${emptyCount}）` : ""}</span>
      </div>
      <div className="ax-card-body event-control">
        {error && <p className="event-error" role="alert">{error}</p>}

        {isOwner && (
          <>
            <MethodsField unitWord={unitWord} value={methods} disabled={busy} onChange={value => run(() => writeMethods(eventId, value), "担当の決め方を変えました")} />
            <div className="event-row">
              <label className="event-check">
                <input type="checkbox" checked={recruit.open === true} disabled={busy} onChange={event => run(() => writeRecruit(eventId, { ...recruit, open: event.target.checked }), event.target.checked ? "参加の受付を始めました" : "参加の受付を止めました")} />
                参加を受け付ける
              </label>
              <label className="event-time event-close-at">
                締切
                <input
                  key={recruit.closeAt || "none"}
                  type="datetime-local"
                  defaultValue={toLocalInput(recruit.closeAt)}
                  disabled={busy || !recruit.open}
                  onBlur={event => {
                    const closeAt = event.target.value ? new Date(event.target.value).getTime() : null
                    if (closeAt !== (recruit.closeAt || null)) run(() => writeRecruit(eventId, { ...recruit, closeAt }), closeAt ? "締切を変えました" : "締切をなくしました")
                  }}
                />
              </label>
              {recruit.closeAt && recruit.closeAt <= Date.now() && <span className="event-hint">締切を過ぎています</span>}
            </div>
          </>
        )}

        {!rosters.length ? (
          <p className="event-hint">このダイヤには、割り当てられる列車がありません。</p>
        ) : (
          <>
            {methods.apply && (
              <div className="event-row">
                <button type="button" className="ax-btn" disabled={busy || !active.length || !emptyCount} onClick={propose}>申請から割り当て案を作る</button>
                <span className="event-hint">空いている{unitWord}に、希望・参加できる時間・申請順から入れます。</span>
              </div>
            )}
            <ul className="event-rosters">
              {rosters.map(roster => {
                const holder = holderOf(roster.id)
                const person = active.find(item => item.uid === holder)
                return (
                  <li key={roster.id} className={changes.includes(roster) ? "is-changed" : ""}>
                    <span>
                      <b>{roster.name}</b>
                      <small>{rosterTime(roster)} / {roster.trainCount}本{person && !fitsTime(roster, person) ? <em> 参加できる時間の外です</em> : ""}</small>
                    </span>
                    {editable ? (
                      <select aria-label={`${roster.name} の担当`} value={holder} disabled={busy} onChange={event => setDraft({ ...draft, [roster.id]: event.target.value })}>
                        <option value="">担当なし</option>
                        {holder && !person && <option value={holder}>{nameOf(holder)}</option>}
                        {active.map(item => <option key={item.uid} value={item.uid}>{optionText(item, roster)}</option>)}
                      </select>
                    ) : holder ? (
                      <span className="event-holder">{nameOf(holder)}<button type="button" className="ax-btn" disabled={busy} onClick={() => clear(roster)}>外す</button></span>
                    ) : <small>空き</small>}
                  </li>
                )
              })}
              {orphans.map(([id, item]) => (
                <li key={id}>
                  <span><b>{item.rosterName}</b><small><em>今のダイヤにない担当です</em></small></span>
                  <span className="event-holder">{item.name}<button type="button" className="ax-btn" disabled={busy} onClick={() => clear({ id, name: item.rosterName })}>外す</button></span>
                </li>
              ))}
            </ul>
            {changes.length > 0 && (
              <div className="event-row event-save">
                <button type="button" className="ax-btn primary" disabled={busy} onClick={save}>{changes.length}{unitWord}の変更を確定して知らせる</button>
                <button type="button" className="ax-btn" disabled={busy} onClick={() => { setDraft({}); setMessage("") }}>変更を取り消す</button>
              </div>
            )}
          </>
        )}
        <p className="event-hint" role="status">{message}</p>
      </div>

      {list.length > 0 && (
        <ul className="event-list event-people">
          {list.map(person => {
            const mine = rostersOf(person.uid)
            const isDispatcher = dispatchers[person.uid] === true
            return (
              <li key={person.uid} className={isActive(person) ? "" : "is-off"}>
                <div>
                  <b>{person.name}</b>{" "}
                  <span className="event-state">
                    {!isActive(person) ? "辞退" : isDispatcher ? "指令" : mine.length ? mine.map(roster => roster.name).join("・") : "担当なし"}
                  </span>
                  {isActive(person) && (
                    <small>
                      希望: {ROLES[person.role] || "乗務員"}
                      {methods.apply && ` / ${availableText(person)}`}
                      {methods.apply && person.role !== "dispatcher" && ` / ${person.wishes.map(id => rosters.find(roster => roster.id === id)?.name).filter(Boolean).join(" → ") || `${unitWord}はおまかせ`}`}
                      {person.roblox && ` / Roblox: ${person.roblox}`}
                      {person.discord && ` / Discord: ${person.discord}`}
                    </small>
                  )}
                  {person.note && <p>{person.note}</p>}
                </div>
                {isOwner && (isActive(person) || isDispatcher) && person.uid !== meta.ownerUid && (
                  <button type="button" className="ax-btn" disabled={busy} onClick={() => run(() => setDispatcher(eventId, person.uid, !isDispatcher), isDispatcher ? `${person.name}さんを指令から外しました` : `${person.name}さんを指令にしました`)}>
                    {isDispatcher ? "指令から外す" : "指令にする"}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export default CrewPanel
