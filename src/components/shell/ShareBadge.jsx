import { Link } from "react-router-dom"
import { useShare } from "../../context/ShareContext"
import Icon from "./Icon.jsx"
import { datasetLabel } from "./navConfig.js"
import { useAuthUser } from "./useAuthUser.js"

// 共有ダイヤを見ているあいだ、ヘッダーのダイヤ切替の代わりに出す
function ShareBadge() {
  const { dataset, loading } = useShare()
  const { user } = useAuthUser()

  return (
    <div className="ax-share-badge">
      <span className="ax-share-badge-label">
        <Icon name="share" size={14} />
        <span>共有ダイヤを閲覧中</span>
      </span>
      <span className="ax-share-badge-name" title={dataset ? datasetLabel(dataset) : ""}>
        {loading ? "読み込み中…" : dataset ? datasetLabel(dataset) : "—"}
      </span>
      {/* ログインしていないときは右上のログインボタンがあるので出さない */}
      {user && (
        <Link className="ax-share-badge-back" to="/dashboard" title="自分のダイヤに戻る">
          <Icon name="home" size={14} />
          <span>自分のダイヤに戻る</span>
        </Link>
      )}
    </div>
  )
}

export default ShareBadge
