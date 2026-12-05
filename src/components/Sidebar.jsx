import { Link, NavLink } from "react-router-dom"
import Icon from "./shell/Icon.jsx"
import DiscordSymbol from "./brand/DiscordSymbol.jsx"
import { shareNavGroups, visibleNavGroups } from "./shell/navConfig.js"
import { useAuthUser } from "./shell/useAuthUser.js"
import { useShare } from "../context/ShareContext"

function Sidebar({ onNavigate }) {
  const { user, isAdmin, isBeta } = useAuthUser()
  const { shareId } = useShare()
  // 共有ダイヤを見ているあいだは、共有ダイヤのページだけを並べる（押しても自分のダイヤに戻らない）
  const groups = shareId ? shareNavGroups(shareId) : visibleNavGroups(isAdmin, isBeta)

  return (
    <nav className="ax-nav" aria-label="メインナビゲーション">
      {groups.map(group => (
        <div className="ax-nav-group" key={group.label}>
          <div className="ax-nav-label">{group.label}</div>

          {group.items.map(item => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) => (isActive ? "active" : "")}
              title={item.key ? `${item.label}（G → ${item.key.toUpperCase()}）` : item.label}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.tag && (
                <em className={`ax-nav-tag ${item.admin && group.admin ? "adm" : ""}`}>
                  {item.tag}
                </em>
              )}
            </NavLink>
          ))}
        </div>
      ))}

      {shareId && (
        <div className="ax-nav-group">
          <div className="ax-nav-label">ACTIS</div>
          <Link to={user ? "/dashboard" : "/"} onClick={onNavigate}>
            <Icon name="home" />
            <span>{user ? "自分のダイヤに戻る" : "ACTISのトップへ"}</span>
          </Link>
        </div>
      )}

      <div className="ax-nav-foot">
        <a className="ax-nav-discord" href="https://discord.gg/d6wh6KtYB4" target="_blank" rel="noopener noreferrer">
          <DiscordSymbol color="white" height={11} />
          公式Discord
        </a>
        <Link to="/updates" onClick={onNavigate}>アップデート履歴</Link>
        <Link to="/contact" onClick={onNavigate}>お問い合わせ</Link>
        <Link to="/privacy" onClick={onNavigate}>プライバシーポリシー</Link>
        <Link to="/terms" onClick={onNavigate}>利用規約</Link>
        <span>© 2026 ACTIS / goshi4058</span>
      </div>
    </nav>
  )
}

export default Sidebar
