import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import Header from "../Header.jsx"
import DiaTabs from "./DiaTabs.jsx"
import Sidebar from "../Sidebar.jsx"
import CommandPalette from "./CommandPalette.jsx"
import { NAV_GROUPS, SHARE_NAV_ITEMS } from "./navConfig.js"
import { useAuthUser } from "./useAuthUser.js"
import EventBar from "../event/EventBar.jsx"
import { sharePath, useShare } from "../../context/ShareContext"

const STORAGE_NAV = "actis.navCollapsed"

// 乗務員画面と TID は、画面いっぱいに使うので枠を出さない
const FULL_PAGE = /^\/event\/[^/]+\/(crew|tid)\/?$/

const SITE_PAGES = new Set(["/", "/tools", "/tractis", "/dev/tractis", "/privacy", "/terms", "/contact", "/updates"])

function readStorage(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 保存できない環境では無視
  }
}

function isTyping(target) {
  return Boolean(target?.closest?.("input, textarea, select, [contenteditable='true']"))
}

const SHORTCUTS = Object.fromEntries(
  NAV_GROUPS.flatMap(group => group.items)
    .filter(item => item.key)
    .map(item => [item.key, item.path])
)

const SHARE_SHORTCUTS = Object.fromEntries(
  SHARE_NAV_ITEMS.filter(item => item.key).map(item => [item.key, item.path])
)

// ヘッダー・サイドバー・検索パレットをまとめたアプリ全体の枠
function AppLayout({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { isAdmin, isBeta } = useAuthUser()
  const { shareId } = useShare()

  const [collapsed, setCollapsed] = useState(() => readStorage(STORAGE_NAV, "0") === "1")
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const gPressedAt = useRef(0)

  useEffect(() => {
    writeStorage(STORAGE_NAV, collapsed ? "1" : "0")
  }, [collapsed])

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  const toggleNav = useCallback(() => {
    if (window.matchMedia("(max-width: 760px)").matches) {
      setMobileOpen(value => !value)
    } else {
      setCollapsed(value => !value)
    }
  }, [])

  const paletteActions = useMemo(() => [
    { icon: "panel", label: "サイドバーを折りたたむ／広げる", hint: "[", run: toggleNav },
  ], [toggleNav])

  useEffect(() => {
    const onKeyDown = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setPaletteOpen(value => !value)
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) {
        return
      }
      if (event.key === "/") {
        const pageSearch = document.querySelector("[data-page-search]")
        event.preventDefault()
        if (pageSearch) {
          pageSearch.focus()
        } else {
          setPaletteOpen(true)
        }
        return
      }
      if (event.key === "[") {
        toggleNav()
        return
      }
      const key = event.key.toLowerCase()
      if (key === "g") {
        gPressedAt.current = Date.now()
        return
      }
      // 共有ダイヤを見ているあいだは、共有ダイヤのページへ移動する
      const target = shareId
        ? (SHARE_SHORTCUTS[key] !== undefined ? sharePath(shareId, SHARE_SHORTCUTS[key]) : "")
        : SHORTCUTS[key]
      if (gPressedAt.current && Date.now() - gPressedAt.current < 1000 && target) {
        gPressedAt.current = 0
        navigate(target)
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [navigate, toggleNav, shareId])

  // トップページ・ツール（/tools 以下、TrACTIS のテスト版）・規約類・お問い合わせ・アップデート履歴は
  // アプリの枠を使わない独自デザイン
  if (SITE_PAGES.has(location.pathname) || location.pathname.startsWith("/tools/") || FULL_PAGE.test(location.pathname)) {
    return children
  }

  return (
    <div className={`ax-shell ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
      <Header
        onToggleNav={toggleNav}
        onOpenSearch={() => setPaletteOpen(true)}
      />

      <Sidebar onNavigate={() => setMobileOpen(false)} />
      {mobileOpen && <div className="ax-scrim" onClick={() => setMobileOpen(false)} />}

      <main className="ax-main"><EventBar /><DiaTabs />{children}</main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        isAdmin={isAdmin}
        isBeta={isBeta}
        actions={paletteActions}
      />
    </div>
  )
}

export default AppLayout
