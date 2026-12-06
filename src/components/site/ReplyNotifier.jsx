import { useState } from "react"
import { Link, useLocation } from "react-router-dom"
import Icon from "../shell/Icon.jsx"
import { useAuthUser } from "../shell/useAuthUser.js"
import { useMyContacts } from "./useMyContacts.js"
import { lastReply } from "../../utils/contact.js"
import "../../pages/site/Site.css"

const DISMISS_KEY = "actis.replyToastDismissed"

function readDismissed() {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISS_KEY) || "[]")
  } catch {
    return []
  }
}

function writeDismissed(list) {
  try {
    sessionStorage.setItem(DISMISS_KEY, JSON.stringify(list.slice(-50)))
  } catch {
    // 保存できない環境では、このページを開いている間だけ閉じた扱い
  }
}

// お問い合わせに運営から返信が届いたら、サイトのどのページにいても右下に知らせる。
// 「見る」でお問い合わせページのそのやりとりを開くと既読になり、消える。
// 「閉じる」はこの返信についてだけ、ブラウザを閉じるまで出さない（次の返信が来たらまた出る）
export default function ReplyNotifier() {
  const { user } = useAuthUser()
  const { items } = useMyContacts(user)
  const location = useLocation()
  const [dismissed, setDismissed] = useState(readDismissed)

  const unread = items.filter(item => item.unread)
  const pending = unread.filter(item => !dismissed.includes(lastReply(item)?.id || item.id))

  if (!user || pending.length === 0 || location.pathname === "/contact") return null

  const latest = pending[0]
  const reply = lastReply(latest)
  const dismiss = () => {
    const next = [...dismissed, ...pending.map(item => lastReply(item)?.id || item.id)]
    setDismissed(next)
    writeDismissed(next)
  }

  return (
    <div className="st-toast" role="status" aria-live="polite">
      <span className="st-toast-icon"><Icon name="bell" size={18} /></span>
      <div>
        <strong>{pending.length > 1 ? `${pending.length}件のお問い合わせに返信が届きました` : "お問い合わせに返信が届きました"}</strong>
        <p>{reply?.body || "運営から返信がありました。"}</p>
        <div className="st-toast-actions">
          <Link to={`/contact?tab=history&m=${encodeURIComponent(latest.id)}`}>返信を見る</Link>
          <button type="button" onClick={dismiss}>あとで</button>
        </div>
      </div>
      <button type="button" className="st-toast-close" onClick={dismiss} aria-label="閉じる">×</button>
    </div>
  )
}
