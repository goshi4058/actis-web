import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { onValue, ref } from "firebase/database"
import { database } from "../../firebase/config"
import { eventPath } from "../../context/ShareContext"
import { useAuthUser } from "../shell/useAuthUser.js"
import Icon from "../shell/Icon.jsx"
import { assignedKey, markApplicationsSeen, markJoinedSeen } from "../../event/eventStore"
import "../../pages/site/Site.css"

const DAY = 86400000
const NONE = []

// お知らせを見張る運転会だけ（終わって2日たったもの・日時未定のまま60日たったものは見ない）
const isCurrent = item => (item.plannedAt ? item.plannedAt > Date.now() - 2 * DAY : (item.createdAt || item.at || 0) > Date.now() - 60 * DAY)

// 値（null はデータなし、undefined は読み込み中か読めないもの）
function useValue(path) {
  const [state, setState] = useState({ path: "", value: undefined })
  useEffect(() => {
    if (!path) return undefined
    return onValue(ref(database, path), snapshot => setState({ path, value: snapshot.val() }), () => setState({ path, value: undefined }))
  }, [path])
  return state.path === path ? state.value : undefined
}

function useCurrentEvents(path) {
  const value = useValue(path)
  return useMemo(() => (value ? Object.entries(value).map(([id, item]) => ({ id, ...item })).filter(isCurrent) : NONE), [value])
}

function Toast({ title, text, to, action, onClose }) {
  return (
    <div className="st-toast" role="status" aria-live="polite">
      <span className="st-toast-icon"><Icon name="flag" size={18} /></span>
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
        <div className="st-toast-actions">
          <Link to={to} onClick={onClose}>{action}</Link>
        </div>
      </div>
      <button type="button" className="st-toast-close" onClick={onClose} aria-label="閉じる">×</button>
    </div>
  )
}

const warn = error => console.error("ACTIS: お知らせの既読を保存できませんでした", error)

// 主催者へ: 申請・変更・辞退が届いた
function HostToast({ uid, event }) {
  const applications = useValue(`sessions/${event.id}/applications`)
  const fresh = Object.entries(applications || {})
    .filter(([id, item]) => id !== uid && (item?.updatedAt || 0) > (event.seenAt || 0))
    .map(([, item]) => item)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  if (!fresh.length) return null

  const verb = fresh[0].withdrawn ? "が参加を辞退しました" : fresh[0].updatedAt !== fresh[0].at ? "が申請の内容を変えました" : "から参加の申請です"
  return (
    <Toast
      title={fresh.every(item => item.withdrawn) ? "参加の辞退がありました" : "申請が届きました"}
      text={`「${event.title}」 ${fresh[0].name}さん${verb}${fresh.length > 1 ? `（ほか${fresh.length - 1}件）` : ""}`}
      to={`${eventPath(event.id)}#crew`}
      action="申請を見る"
      onClose={() => markApplicationsSeen(uid, event.id).catch(warn)}
    />
  )
}

// 申請した人へ: 受け付けた・担当が決まった（変わった）
function JoinedToast({ uid, event }) {
  const assignments = useValue(`sessions/${event.id}/assignments`)
  const dispatcherValue = useValue(`sessions/${event.id}/dispatchers/${uid}`)
  const dispatcher = dispatcherValue === true
  const loaded = assignments !== undefined && dispatcherValue !== undefined
  const mine = Object.entries(assignments || {}).filter(([, item]) => item?.uid === uid)
  const key = assignedKey(mine.map(([id]) => id), dispatcher)
  const to = `${eventPath(event.id)}#join`

  if (loaded && !key && event.seen) {
    return (
      <Toast
        title="担当から外れました"
        text={`「${event.title}」 主催者が担当を変えました。`}
        to={to}
        action="申請を見る"
        onClose={() => markJoinedSeen(uid, event.id, { seen: "", notice: null }).catch(warn)}
      />
    )
  }
  if (loaded && key && key !== event.seen) {
    const names = [...(dispatcher ? ["指令"] : []), ...mine.map(([, item]) => item.rosterName)]
    return (
      <Toast
        title={event.seen ? "担当が変わりました" : "担当が決まりました"}
        text={`「${event.title}」 ${names.join("・")}`}
        to={to}
        action="担当を見る"
        onClose={() => markJoinedSeen(uid, event.id, { seen: key, notice: null }).catch(warn)}
      />
    )
  }
  if (event.notice) {
    return (
      <Toast
        title={event.notice === "changed" ? "申請の変更を受け付けました" : "申請を受け付けました"}
        text={`「${event.title}」 担当が決まったら、ここでお知らせします。`}
        to={to}
        action="申請を見る"
        onClose={() => markJoinedSeen(uid, event.id, { notice: null }).catch(warn)}
      />
    )
  }
  return null
}

// 運転会のお知らせ。サイトのどのページにいても右下に出す
function EventNotifier() {
  const { user } = useAuthUser()
  const uid = user?.uid || ""
  const hosted = useCurrentEvents(uid && `users/${uid}/events`)
  const joined = useCurrentEvents(uid && `users/${uid}/joinedEvents`)
  if (!uid) return null

  return (
    <>
      {hosted.map(event => <HostToast key={`host-${event.id}`} uid={uid} event={event} />)}
      {joined.map(event => <JoinedToast key={`joined-${event.id}`} uid={uid} event={event} />)}
    </>
  )
}

export default EventNotifier
