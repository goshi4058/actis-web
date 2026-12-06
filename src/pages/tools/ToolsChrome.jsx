import { useEffect } from "react"
import { Link } from "react-router-dom"
import DiscordSymbol from "../../components/brand/DiscordSymbol.jsx"
import { useAuthUser } from "../../components/shell/useAuthUser.js"
import "../Landing.css"
import "./Tools.css"

export const DISCORD_URL = "https://discord.gg/d6wh6KtYB4"

export function DiscordLink({ className = "", label = "Discord", color = "blurple" }) {
  return (
    <a className={className} href={DISCORD_URL} target="_blank" rel="noopener noreferrer">
      <DiscordSymbol color={color} height={15} />
      <span>{label}</span>
    </a>
  )
}

export function usePageTitle(title) {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => { document.title = previous }
  }, [title])
}

// /tools 以下の共通の枠（トップページと同じ見た目のヘッダー・フッター）
export default function ToolsChrome({ children }) {
  const { user, authChecked } = useAuthUser()
  const signedIn = authChecked && Boolean(user)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  return (
    <div className="lp tl">
      <header className="lp-nav">
        <Link to="/" className="lp-logo" aria-label="ACTIS トップ">
          <img className="lp-logo-word" src="/brand/actis-wordmark.png" alt="ACTIS" width="520" height="86" />
          <img className="lp-logo-mark" src="/brand/actis-mark.png" alt="ACTIS" width="240" height="92" />
        </Link>
        <nav className="lp-nav-links" aria-label="サイト内リンク">
          <Link to="/">ACTISとは</Link>
          <Link to="/tools">ツール</Link>
          <Link to="/tools/tractis">TrACTIS</Link>
        </nav>
        <div className="lp-nav-actions">
          <DiscordLink className="lp-nav-discord" />
          {signedIn ? (
            <Link className="lp-btn primary sm" to="/dashboard">ダッシュボード</Link>
          ) : (
            <Link className="lp-btn primary sm" to="/login">サインイン</Link>
          )}
        </div>
      </header>

      {children}

      <footer className="lp-footer">
        <img className="lp-footer-logo" src="/brand/actis-logo.png" alt="ACTIS — Advanced Crew & Train Information System" width="900" height="185" />
        <nav aria-label="フッター">
          <Link to="/">ACTISとは</Link>
          <Link to="/tools">ツール</Link>
          <Link to="/dashboard">ダッシュボード</Link>
          <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">公式Discord</a>
          <Link to="/privacy">プライバシーポリシー</Link>
          <Link to="/terms">利用規約</Link>
        </nav>
        <span>© 2026 ACTIS / goshi4058</span>
      </footer>
    </div>
  )
}
