import { Link } from "react-router-dom"
import Icon from "../../components/shell/Icon.jsx"
import ToolsChrome, { usePageTitle } from "./ToolsChrome.jsx"

// ACTIS が提供するツールの一覧。ツールが増えたらここに足す
const TOOLS = [
  {
    path: "/tools/tractis",
    logo: "/brand/tractis-logo.png",
    logoHeight: 254,
    name: "TrACTIS",
    full: "Transfer for ACTIS",
    status: "開発中",
    text: "旧 OuDia の .oud ファイルを ACTIS で使えるようにする補完ツール。秒・駅の配線・番線・運用・入換を補って、ACTIS にそのまま渡せます。",
    tags: [".oud 対応", "サインインなしで使える", "設定ファイルで続きから"],
  },
  {
    // 別のサイト（Worker）なので外部リンク
    href: "https://bve-tracker.actis-web.com/",
    logo: "/brand/bve-tracker-logo.png",
    logoHeight: 220,
    name: "BveTracker",
    full: "for BVE Trainsim 5.8 & 6",
    text: "BVE Trainsim の運転を記録して振り返るツール。ランカーブ・停車位置・時刻のずれ・制限速度を自動で記録して、あとから見返せます。",
    tags: ["BVE 5.8 / 6", "BveEX の拡張機能", "無料"],
  },
]

function Tools() {
  usePageTitle("ツール一覧 | ACTIS")

  return (
    <ToolsChrome>
      <section className="lp-section tl-top tl-list">
        <div className="lp-head">
          <p className="lp-eyebrow">Tools</p>
          <h1 className="tl-h1">ACTIS のツール</h1>
          <p className="tl-lead">ACTIS 本体とは別に、ダイヤの準備や変換、運転の記録に使える道具をまとめています。</p>
        </div>

        <div className="tl-grid">
          {TOOLS.map(tool => {
            const body = (
              <>
                <div className="tl-tool-brand">
                  {tool.logo
                    ? <img src={tool.logo} alt={`${tool.name} — ${tool.full}`} width="1200" height={tool.logoHeight} />
                    : <span className="tl-tool-name">{tool.name}<small>{tool.full}</small></span>}
                  {tool.status && <span className="tl-badge">{tool.status}</span>}
                </div>
                <p>{tool.text}</p>
                <ul className="tl-tags">
                  {tool.tags.map(tag => <li key={tag}>{tag}</li>)}
                </ul>
                <span className="tl-tool-go">{tool.href ? "サイトを開く" : "詳しく見る"}<Icon name="chevRight" size={14} /></span>
              </>
            )
            return tool.href
              ? <a className="lp-card tl-tool" href={tool.href} target="_blank" rel="noopener" key={tool.href}>{body}</a>
              : <Link className="lp-card tl-tool" to={tool.path} key={tool.path}>{body}</Link>
          })}
        </div>
      </section>
    </ToolsChrome>
  )
}

export default Tools
