import SiteChrome, { DISCORD_URL, DiscordLink, usePageTitle } from "../../components/site/SiteChrome.jsx"
import "./Tools.css"

export { DISCORD_URL, DiscordLink, usePageTitle }

const TOOLS_NAV = [
  { to: "/", label: "ACTISとは" },
  { to: "/tools", label: "ツール" },
  { to: "/tools/tractis", label: "TrACTIS" },
]

// /tools 以下の共通の枠（トップページと同じ見た目のヘッダー・フッター）
export default function ToolsChrome({ children }) {
  return (
    <SiteChrome className="tl" nav={TOOLS_NAV}>
      {children}
    </SiteChrome>
  )
}
