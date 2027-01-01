import { useEffect, useRef, useState } from "react"
import { useDiaSec } from "../../context/EventContext"
import { formatDia } from "../../event/eventClock"
import { ackNotice, confirmStop, raiseAlarm, reportDelay, reportMark } from "../../event/deskStore"
import { currentLeg, delayFromMark, delayMinutes, delayText, destinationOf, isNoticeFor, markChoices, noticeLabel, placeOf, positionOf, previousLeg, typeOf } from "../../event/runState"
import HoldButton from "./HoldButton.jsx"

const DELAYS = [0, 1, 2, 3]
const hm = sec => formatDia(sec, false)

function DelayButtons({ value, onReport, busy }) {
  const [custom, setCustom] = useState(null)
  const minutes = value === null ? null : delayMinutes(value)
  if (custom !== null) {
    return (
      <form className="crew-delay-form" onSubmit={event => { event.preventDefault(); onReport(custom); setCustom(null) }}>
        <button type="button" onClick={() => setCustom(Math.max(0, custom - 1))} aria-label="1分減らす">−</button>
        <output>{custom}分</output>
        <button type="button" onClick={() => setCustom(Math.min(99, custom + 1))} aria-label="1分増やす">＋</button>
        <button type="submit" className="is-send">送る</button>
        <button type="button" onClick={() => setCustom(null)}>戻る</button>
      </form>
    )
  }
  return (
    <div className="crew-delays">
      {DELAYS.map(item => (
        <button type="button" key={item} disabled={busy} aria-pressed={minutes === item} className={minutes === item ? "on" : ""} onClick={() => onReport(item)}>
          {item ? `${item}分` : "定時"}
        </button>
      ))}
      <button type="button" disabled={busy} aria-pressed={minutes > 3} className={minutes > 3 ? "on" : ""} onClick={() => setCustom(Math.max(4, minutes || 0))}>
        {minutes > 3 ? `${minutes}分` : "その他"}
      </button>
    </div>
  )
}

// 防護無線を受けたときの画面
function AlarmView({ alarm, sec, stopped, busy, muted, onStop, onMute, more }) {
  return (
    <div className="crew-alarm" role="alert">
      <header><b>防護無線を受信</b><time>{formatDia(sec ?? NaN)}</time></header>
      <p className="crew-alarm-word">{stopped ? "停止を確認" : <>すぐに<br />停止</>}</p>
      <p className="crew-alarm-note">{stopped ? "指令から解除の連絡があるまで、動かないでください。" : "駅間でもその場で止まり、指令の指示を待ってください。"}</p>
      <dl>
        <dt>発報</dt><dd>{alarm.trainNo ? `${alarm.trainNo}（${alarm.name}）` : `指令（${alarm.name}）`}</dd>
        <dt>場所</dt><dd>{alarm.place || "—"}</dd>
        <dt>時刻</dt><dd>{formatDia(alarm.diaSec)}</dd>
      </dl>
      {more > 0 && <p className="crew-alarm-note">ほかに{more}件の防護無線が出ています。</p>}
      {!stopped && <button type="button" className="crew-big is-white" disabled={busy} onClick={onStop}>停止しました</button>}
      {!stopped && !muted && <button type="button" className="crew-plain" onClick={onMute}>警報音を止める</button>}
    </div>
  )
}

function NoticeCard({ notice, acked, busy, onAck }) {
  return (
    <article className={`crew-notice ${acked ? "is-acked" : ""}`}>
      <header><b>{noticeLabel(notice.type)}</b><span>第{notice.no}号</span><time>指令 {hm(notice.diaSec)}</time></header>
      <p>{notice.body}</p>
      {acked ? <small>{hm(acked.diaSec)} 受領</small> : <button type="button" className="crew-big" disabled={busy} onClick={onAck}>受領しました</button>}
    </article>
  )
}

// 列車の停車駅の一覧（遅れを足した見込みつき）
function LegTable({ leg, delay, position }) {
  return (
    <table className="crew-table">
      <tbody>
        {leg.line.filter(stop => !stop.pass).map(stop => {
          const index = leg.line.indexOf(stop)
          const passed = position && (position.phase === "done" || (position.next >= 0 && index < position.next))
          const last = index === leg.line.length - 1
          return (
            <tr key={stop.index} className={passed ? "is-passed" : index === position?.next ? "is-next" : ""}>
              <th>{stop.name}</th>
              <td>{stop.track && `${stop.track}番線`}</td>
              <td>{index === 0 ? "" : hm(stop.arr)}{last ? " 着" : ""}</td>
              <td>{last ? "" : hm(stop.dep)}</td>
              <td className="crew-late">{delay >= 60 && !passed ? hm((last ? stop.arr : stop.dep) + delay) : ""}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/**
 * 乗務員の画面の中身。乗務員画面と、最前面の小窓（compact）で同じものを使う。
 * run は useEventRun() の戻り値、legs は担当の列車、muted は警報音を止めた防護無線のID
 */
function CrewView({ run, legs, compact = false, dark = false, timerWindow = window, muted, onMute, children = null }) {
  const sec = useDiaSec(timerWindow)
  const [tab, setTab] = useState("run")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const sent = useRef(null)
  const [done, setDone] = useState("")
  useEffect(() => () => clearTimeout(sent.current), [])

  const { eventId, desk, delays, mine, uid, name } = run
  const rosterIds = mine.map(duty => duty.rosterId)
  const index = sec === null ? 0 : currentLeg(legs, sec, delays)
  const leg = legs[index] || null
  const previous = previousLeg(legs, index)
  const upcoming = index < 0 ? [] : legs.slice(index + 1).filter(item => !delays.get(item.key)?.cancelled)
  const delay = leg ? delays.get(leg.key)?.sec || 0 : 0
  const position = leg && sec !== null ? positionOf(leg.line, sec, delays.get(leg.key)) : null
  const rosterOf = item => mine.find(duty => duty.legs.includes(item))
  const who = item => ({ uid, name, rosterId: (item && rosterOf(item)?.rosterId) || rosterIds[0] })

  const act = async (action, text) => {
    setBusy(true)
    setError("")
    try {
      await action()
      setDone(text)
      clearTimeout(sent.current)
      sent.current = setTimeout(() => setDone(""), 2500)
    } catch (err) {
      console.error("Crew action error:", err)
      setError("送れませんでした。通信を確かめて、もう一度押してください。")
    } finally {
      setBusy(false)
    }
  }
  const report = item => minutes => act(
    () => reportDelay({ eventId, who: who(item), train: item.train, trainKey: item.key, sec: minutes * 60, diaSec: sec }),
    minutes ? `${minutes}分遅れと報告しました` : "定時と報告しました"
  )

  const mark = (item, stop, kind) => {
    const late = delayFromMark(stop, kind, sec)
    act(() => reportMark({ eventId, who: who(item), train: item.train, trainKey: item.key, stop, kind, delay: late, diaSec: sec }), `${stop.name} ${kind === "arr" ? "到着" : "出発"}（${delayText(late)}）`)
  }
  const isMarked = (item, stop, kind) => {
    const last = delays.get(item.key)?.mark
    return Boolean(last) && last.stop === stop.index && (last.kind === kind || kind === "arr")
  }
  // 乗務する区間の最初の駅の到着と、最後の駅の出発は、前後の人の担当
  const choices = leg && position ? markChoices(leg.line, position) : []

  const active = desk.alarms.filter(item => !item.cleared)
  const waiting = active.find(item => !desk.stops[item.id]?.[uid])
  const alarm = waiting || active[0]
  const notices = desk.notices.filter(notice => isNoticeFor(notice, rosterIds)).reverse()
  const ackOf = notice => desk.acks[notice.id]?.[uid]
  const unread = notices.filter(notice => !ackOf(notice))
  const acknowledge = notice => act(() => ackNotice({ eventId, who: who(leg), noticeId: notice.id, diaSec: sec }), "受領を伝えました")

  if (alarm) {
    return (
      <div className={`crew ${compact ? "is-compact" : ""} ${dark ? "is-dark" : ""}`}>
        <AlarmView
          alarm={alarm}
          sec={sec}
          more={active.length - 1}
          stopped={!waiting}
          busy={busy}
          muted={muted.has(alarm.id)}
          onMute={() => onMute(alarm.id)}
          onStop={() => act(() => confirmStop({ eventId, alarmId: alarm.id, uid, name, by: uid, diaSec: sec }), "停止を伝えました")}
        />
        {error && <p className="crew-error" role="alert">{error}</p>}
      </div>
    )
  }

  const next = position && position.next >= 0 ? leg.line[position.next] : null
  const last = next && position.next === leg.line.length - 1
  const time = next && (position.leaving || !last ? next.dep : next.arr)
  const word = position?.leaving || !last ? "発" : "着"
  const later = next ? leg.line.slice(position.next + 1).filter(stop => !stop.pass) : []
  const showNotice = compact && unread.length > 0

  return (
    <div className={`crew ${compact ? "is-compact" : ""} ${dark ? "is-dark" : ""}`}>
      <header className="crew-head">
        <time>{formatDia(sec ?? NaN)}</time>
        {leg && <span className={`crew-state ${delayMinutes(delay) ? "is-late" : ""}`}>{delayText(delay)}</span>}
      </header>
      {run.clock?.state !== "running" && <p className="crew-banner">{run.clock?.state === "ended" ? "運転会は終了しました" : "運転開始前です"}</p>}
      {!compact && unread.length > 0 && tab !== "notice" && (
        <button type="button" className="crew-banner is-notice" onClick={() => setTab("notice")}>通告が届いています（{unread.length}件）</button>
      )}

      {showNotice && <div className="crew-body"><NoticeCard notice={unread[unread.length - 1]} busy={busy} onAck={() => acknowledge(unread[unread.length - 1])} /></div>}

      {!showNotice && tab === "run" && (
        <div className="crew-body">
          {leg ? (
            <>
              <div className="crew-train">
                <span className="crew-type" style={leg.train.trainTypeColor ? { borderColor: "currentColor" } : undefined}>{typeOf(leg.train)}</span>
                <h1>{leg.train.trainNo}</h1>
                <span>{destinationOf(leg.train)} ゆき{leg.coupled ? "（併結）" : leg.deadhead ? "（便乗）" : ""}</span>
                {!compact && <small>{rosterOf(leg)?.rosterName}{leg.train.unyo && run.unitWord === "行路" ? ` / ${leg.train.unyo}運用` : ""}</small>}
              </div>
              {next && (
                <section className="crew-next">
                  <div><span>{position.phase === "before" ? "まもなく乗務" : position.leaving ? "停車中" : "次は"}</span><span>{next.track && `${next.track}番線`}</span></div>
                  <div>
                    <h2>{next.name}</h2>
                    <p><b>{hm(time)}</b> {word}{delayMinutes(delay) > 0 && <em>見込み {hm(time + delay)} {word}</em>}</p>
                  </div>
                </section>
              )}
              {!compact && (
                <>
                  <ul className="crew-later">
                    {later.slice(0, 4).map(stop => {
                      const end = stop === leg.line.at(-1)
                      return <li key={stop.index}><b>{stop.name}</b><span>{stop.track && `${stop.track}番線`}</span><time>{end ? `${hm(stop.arr)} 着` : stop.arr === stop.dep ? hm(stop.dep) : `${hm(stop.arr)} / ${hm(stop.dep)}`}</time></li>
                    })}
                  </ul>
                  {later.length > 4 && <p className="crew-more">ほか{later.length - 4}駅</p>}
                  {upcoming[0] && (
                    <p className="crew-after">次の乗務 {upcoming[0].train.trainNo} {destinationOf(upcoming[0].train)}ゆき {upcoming[0].line[0].name} {hm(upcoming[0].line[0].dep)} 発</p>
                  )}
                </>
              )}
            </>
          ) : (
            <p className="crew-empty">{legs.length ? "きょうの乗務は終わりです。お疲れさまでした。" : "担当の列車がありません。"}</p>
          )}
        </div>
      )}

      {!showNotice && tab === "staff" && (
        <div className="crew-body">
          {legs.map((item, i) => {
            const state = delays.get(item.key)
            return (
              <details key={`${item.key}-${i}`} open={i === Math.max(0, index)} className={state?.cancelled ? "is-cancelled" : ""}>
                <summary><b>{item.train.trainNo}</b> {typeOf(item.train)} {destinationOf(item.train)}<span>{state?.cancelled ? "運休" : `${hm(item.line[0].dep)}〜${hm(item.line.at(-1).arr)}`}</span></summary>
                <LegTable leg={item} delay={state?.sec || 0} position={sec === null ? null : positionOf(item.line, sec, state)} />
              </details>
            )
          })}
        </div>
      )}

      {!showNotice && tab === "notice" && (
        <div className="crew-body">
          {notices.length ? notices.map(notice => <NoticeCard key={notice.id} notice={notice} acked={ackOf(notice)} busy={busy} onAck={() => acknowledge(notice)} />)
            : <p className="crew-empty">通告はまだありません。</p>}
        </div>
      )}

      {(showNotice || tab === "run") && (
        <section className="crew-actions">
          {leg && !leg.deadhead && !showNotice && (
            <>
              {/* 着いた直後は、終わった列車の遅れも直せるようにする */}
              {position?.phase === "before" && previous && !previous.deadhead && sec - previous.line.at(-1).arr < 900 && (
                <p className="crew-prev">{previous.train.trainNo} は {delayText(delays.get(previous.key)?.sec)}{!isMarked(previous, previous.line.at(-1), "arr") && <button type="button" disabled={busy} onClick={() => mark(previous, previous.line.at(-1), "arr")}>今 {previous.line.at(-1).name} に到着</button>}<button type="button" disabled={busy} onClick={() => report(previous)(0)}>定時に直す</button></p>
              )}
              {run.clock?.state === "running" && choices.length > 0 && (
                <div className="crew-marks" role="group" aria-label="到着・出発の報告">
                  {choices.map(({ index: i, kind }) => {
                    const stop = leg.line[i], on = isMarked(leg, stop, kind)
                    return <button type="button" key={`${i}-${kind}`} className={on ? "on" : ""} disabled={busy} onClick={() => mark(leg, stop, kind)}><small>{stop.name}</small>{kind === "arr" ? "到着" : "出発"}{on ? " ✓" : ""}</button>
                  })}
                </div>
              )}
              <h3>{leg.train.trainNo} の遅れを報告</h3>
              <DelayButtons value={delays.get(leg.key)?.reported ? delay : null} onReport={report(leg)} busy={busy} />
            </>
          )}
          <HoldButton
            className="crew-alarm-button"
            disabled={busy || sec === null || run.clock?.state !== "running"}
            onHold={() => act(() => raiseAlarm({ eventId, who: who(leg), trainNo: leg?.train.trainNo, place: leg && position ? placeOf(leg.line, position) : "", diaSec: sec }), "")}
          >
            <b>防護無線</b><small>2秒長押しで発報</small>
          </HoldButton>
        </section>
      )}
      <p className={`crew-done ${done ? "is-on" : ""}`} role="status">{done}</p>
      {error && <p className="crew-error" role="alert">{error}</p>}

      {!compact && (
        <nav className="crew-tabs">
          {[["run", "運転"], ["staff", "スタフ"], ["notice", unread.length ? `通告（未受領 ${unread.length}）` : "通告"]].map(([key, label]) => (
            <button type="button" key={key} aria-current={tab === key ? "page" : undefined} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>{label}</button>
          ))}
        </nav>
      )}
      {children}
    </div>
  )
}

export default CrewView
