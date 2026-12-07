import { Link } from "react-router-dom"
import Icon from "../../components/shell/Icon.jsx"
import SiteChrome, { DiscordLink, usePageTitle } from "../../components/site/SiteChrome.jsx"
import { renderDiscordMarkdown } from "../../utils/discordMarkdown.jsx"
import UPDATE_DATES from "../../../.github/update-notes/dates.json"
import "./Site.css"

// Discord に送っているお知らせのファイルを、ビルド時にそのまま取り込む（中身は Discord と同じ）
const NOTE_FILES = import.meta.glob("../../../.github/update-notes/v*.md", {
  query: "?raw",
  import: "default",
  eager: true,
})

function compareVersions(a, b) {
  const pa = a.split(".").map(Number)
  const pb = b.split(".").map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

function formatDate(value) {
  if (!value) return ""
  const [y, m, d] = value.split("-").map(Number)
  return `${y}年${m}月${d}日`
}

// vX.Y.Z.md と、同じバージョンの小さな修正 vX.Y.Z-fix.md（-fix2, -fix3 …）
const UPDATES = Object.entries(NOTE_FILES)
  .map(([path, text]) => {
    const match = path.match(/v(\d+(?:\.\d+)+)(?:-fix(\d*))?\.md$/)
    if (!match) return null
    const isFix = match[2] !== undefined
    const fixNo = isFix ? Number(match[2] || 1) : 0
    const key = isFix ? `${match[1]}-fix${match[2]}` : match[1]
    return {
      key,
      version: match[1],
      fixNo,
      label: isFix ? `v${match[1]}（修正${match[2]}）` : `v${match[1]}`,
      date: UPDATE_DATES[key] || "",
      text,
    }
  })
  .filter(Boolean)
  .sort((a, b) => compareVersions(b.version, a.version) || b.fixNo - a.fixNo)

function Updates() {
  usePageTitle("アップデート履歴 | ACTIS")

  return (
    <SiteChrome className="st">
      <section className="st-hero narrow">
        <div className="st-hero-inner">
          <p className="lp-eyebrow">UPDATES</p>
          <h1>アップデート履歴</h1>
          <p className="st-lead">ACTIS の新しい機能や修正のお知らせです。公式Discordサーバーでも、同じ内容をお知らせしています。</p>
          <div className="st-cta-row">
            <DiscordLink className="lp-btn discord sm" label="Discordで通知を受け取る" color="white" />
            <Link className="lp-btn sm" to="/dashboard">ダッシュボードを開く<Icon name="chevRight" size={14} /></Link>
          </div>
        </div>
      </section>

      <div className="st-body single">
        {UPDATES.length === 0 ? (
          <p className="st-lead">まだお知らせはありません。</p>
        ) : (
          <ol className="st-updates">
            {UPDATES.map((item, index) => (
              <li className="st-update" id={`v${item.key}`} key={item.key}>
                <div className="st-update-side">
                  <a className="st-update-ver" href={`#v${item.key}`}>{item.label}</a>
                  {item.date && <time className="st-update-date" dateTime={item.date}>{formatDate(item.date)}</time>}
                  {index === 0 && <span className="st-update-latest">最新</span>}
                </div>
                <article className="lp-card st-update-card">
                  <div className="st-md">{renderDiscordMarkdown(item.text)}</div>
                </article>
              </li>
            ))}
          </ol>
        )}
      </div>
    </SiteChrome>
  )
}

export default Updates
