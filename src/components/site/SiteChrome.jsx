import { useEffect } from "react"
import { Link } from "react-router-dom"
import DiscordSymbol from "../brand/DiscordSymbol.jsx"
import { useAuthUser } from "../shell/useAuthUser.js"
import "../../pages/Landing.css"

export const DISCORD_URL = "https://discord.gg/d6wh6KtYB4"
// 問い合わせ先（Cloudflare Email Routing で actis254@gmail.com に転送する）
export const CONTACT_EMAIL = "contact@actis-web.com"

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

const DEFAULT_NAV = [
  { to: "/", label: "ACTISとは" },
  { to: "/tools", label: "ツール" },
  { to: "/updates", label: "アップデート" },
]

// トップページと同じ見た目のヘッダー・フッター（ツール・規約・お問い合わせ・アップデート履歴で共通）
export default function SiteChrome({ children, className = "", nav = DEFAULT_NAV }) {
  const { user, authChecked } = useAuthUser()
  const signedIn = authChecked && Boolean(user)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  return (
    <div className={`lp ${className}`.trim()}>
      <header className="lp-nav">
        <Link to="/" className="lp-logo" aria-label="ACTIS トップ">
          <img className="lp-logo-word" src="/brand/actis-wordmark.png" alt="ACTIS" width="520" height="86" />
          <img className="lp-logo-mark" src="/brand/actis-mark.png" alt="ACTIS" width="240" height="92" />
        </Link>
        <nav className="lp-nav-links" aria-label="サイト内リンク">
          {nav.map(item => <Link to={item.to} key={item.to}>{item.label}</Link>)}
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

      <SiteFooter />
    </div>
  )
}

export function SiteFooter({ extraLinks = null }) {
  return (
    <footer className="lp-footer">
      <img className="lp-footer-logo" src="/brand/actis-logo.png" alt="ACTIS — Advanced Crew & Train Information System" width="900" height="185" />
      <nav aria-label="フッター">
        {extraLinks}
        <Link to="/">ACTISとは</Link>
        <Link to="/dashboard">ダッシュボード</Link>
        <Link to="/tools">ツール</Link>
        <Link to="/updates">アップデート履歴</Link>
        <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">公式Discord</a>
        <Link to="/contact">お問い合わせ</Link>
        <Link to="/privacy">プライバシーポリシー</Link>
        <Link to="/terms">利用規約</Link>
      </nav>
      <span>© 2026 ACTIS / goshi4058</span>
    </footer>
  )
}
