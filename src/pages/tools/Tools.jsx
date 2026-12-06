import { Link } from "react-router-dom"
import Icon from "../../components/shell/Icon.jsx"
import ToolsChrome, { usePageTitle } from "./ToolsChrome.jsx"

// ACTIS が提供するツールの一覧。ツールが増えたらここに足す
const TOOLS = [
  {
    path: "/tools/tractis",
    logo: "/brand/tractis-logo.png",
    name: "TrACTIS",
    full: "Transfer for ACTIS",
    status: "開発中",
    text: "旧 OuDia の .oud ファイルを ACTIS で使えるようにする補完ツール。秒・駅の配線・番線・運用・入換を補って、ACTIS にそのまま渡せます。",
    tags: [".oud 対応", "サインインなしで使える", "設定ファイルで続きから"],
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
          <p className="tl-lead">ACTIS 本体とは別に、ダイヤの準備や変換に使える道具をまとめています。</p>
        </div>

        <div className="tl-grid">
          {TOOLS.map(tool => (
            <Link className="lp-card tl-tool" to={tool.path} key={tool.path}>
              <div className="tl-tool-brand">
                <img src={tool.logo} alt={`${tool.name} — ${tool.full}`} width="1200" height="254" />
                {tool.status && <span className="tl-badge">{tool.status}</span>}
              </div>
              <p>{tool.text}</p>
              <ul className="tl-tags">
                {tool.tags.map(tag => <li key={tag}>{tag}</li>)}
              </ul>
              <span className="tl-tool-go">詳しく見る<Icon name="chevRight" size={14} /></span>
            </Link>
          ))}
        </div>
      </section>
    </ToolsChrome>
  )
}

export default Tools
