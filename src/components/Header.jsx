import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import UserMenu from "./usermenu.jsx"
import Icon from "./shell/Icon.jsx"
import { useEvent } from "../context/EventContext"
import DatasetSwitch from "./shell/DatasetSwitch.jsx"

// package.json の "version"（vite.config の define で埋め込む）
const APP_VERSION = __APP_VERSION__

function Clock() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <span className="ax-clock">
      {now.toLocaleTimeString("ja-JP", { hour12: false })}
    </span>
  )
}

function Header({ onToggleNav, onOpenSearch }) {
  const { eventId } = useEvent()
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

  return (
    <header className="ax-topbar">
      <Link to="/dashboard" className="ax-brand" title="ダッシュボードへ">
        <span className="ax-brand-mark"><img src="/brand/actis-mark.png" alt="" width="240" height="92" /></span>
        <span className="ax-brand-text">
          <b>ACTIS</b>
          <small>v{APP_VERSION}</small>
        </span>
      </Link>

      <button
        type="button"
        className="ax-icon-btn"
        onClick={onToggleNav}
        title="サイドバーを切り替え（[）"
        aria-label="サイドバーを切り替え"
      >
        <Icon name="panel" />
      </button>

      <DatasetSwitch />

      <button type="button" className="ax-search-btn" onClick={onOpenSearch}>
        <Icon name="search" size={16} />
        <span>列車番号・運用・ページを検索</span>
        <kbd>{isMac ? "⌘ K" : "Ctrl K"}</kbd>
      </button>

      <div className="ax-top-right">
        {/* 運転会では共通の時計（EventBar）だけを出す */}
        {!eventId && <Clock />}
        <UserMenu />
      </div>
    </header>
  )
}

export default Header
