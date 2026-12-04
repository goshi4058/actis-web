import { useState } from "react"
import { Link } from "react-router-dom"
import Icon from "../../components/shell/Icon.jsx"
import ToolsChrome, { DiscordLink, usePageTitle } from "./ToolsChrome.jsx"

// TrACTIS（Transfer for ACTIS）の紹介ページ。ツール本体は開発中
const FLOW = [
  { label: ".oud", sub: "旧 OuDia のダイヤ" },
  { label: "TrACTIS", sub: "秒・番線・運用を補う", main: true },
  { label: "ACTIS", sub: "発車標・時刻表・スタフ" },
]

const STEPS = [
  { title: "読み込み", text: ".oud をドロップ。前に書き出した設定ファイル（.actis.json）も一緒に選べば、続きから始められます。" },
  { title: "秒の調整", text: "旧 OuDia の時刻は分まで。駅ごとの着発に秒を足せます。「普通の発車は +15秒」のような決まりでまとめて調整も。" },
  { title: "駅の配線", text: "列車の止まり方から、駅に必要なホームと留置線の数を提案。根拠を見ながら直せます。" },
  { title: "番線の割り当て", text: "配線に合わせて列車の番線を自動で割り当て。重なりは赤で知らせます。" },
  { title: "運用・運番", text: "折り返しから運用のつながりを推測して運番を付けます。出区・入区などの入換もここで。" },
  { title: "確認して書き出す", text: "ACTIS にアップロード（新規／上書き）するか、設定ファイルに書き出します。" },
]

const PREVIEWS = [
  { src: "/tools/tractis/preview-1.webp", title: "読み込み" },
  { src: "/tools/tractis/preview-2.webp", title: "秒の調整" },
  { src: "/tools/tractis/preview-3.webp", title: "駅の配線" },
  { src: "/tools/tractis/preview-4.webp", title: "番線の割り当て" },
  { src: "/tools/tractis/preview-5.webp", title: "運用・運番" },
  { src: "/tools/tractis/preview-6.webp", title: "確認して書き出す" },
]

const POINTS = [
  { icon: "shield", title: "手元だけでも使える", text: "サインインなし・ブラウザの中だけで作業できます。サーバーに送るのは「ACTIS にアップロード」を押したときだけ。" },
  { icon: "db", title: "元の .oud は書き換えない", text: "補った内容は別に持ちます。.oud を直して読み込み直しても、当てはまるところはそのまま使えます。" },
  { icon: "down", title: "設定ファイルで続きから", text: "補った内容は .actis.json に書き出せます。次に .oud と一緒に選べば自動で入ります。" },
]

function TrActis() {
  usePageTitle("TrACTIS — Transfer for ACTIS | ACTIS")
  const [active, setActive] = useState(0)
  const preview = PREVIEWS[active]

  return (
    <ToolsChrome>
      <section className="lp-section tl-top">
        <nav className="tl-crumbs" aria-label="パンくず">
          <Link to="/tools">ツール</Link>
          <Icon name="chevRight" size={12} />
          <span>TrACTIS</span>
        </nav>

        <div className="lp-tractis tl-hero">
          <div className="lp-tractis-top">
            <div className="lp-tractis-copy">
              <div className="lp-tractis-brand">
                <h1 className="tl-visually-hidden">TrACTIS — Transfer for ACTIS</h1>
                <img src="/brand/tractis-logo.png" alt="TrACTIS — Transfer for ACTIS" width="1200" height="254" />
                <span className="lp-tractis-badge">開発中</span>
              </div>
              <p>
                TrACTIS（Transfer for ACTIS）は、旧 OuDia の .oud ファイルを ACTIS で使えるようにする補完ツールです。旧 OuDia にない秒・駅の配線・番線・運用・入換を補って、発車標やスタフまでそのまま使えるようにします。
              </p>
              <p className="tl-note">
                いまは開発中です。公開までもう少しお待ちください。進み具合は公式Discordでお知らせします。
              </p>
              <div className="lp-cta">
                <DiscordLink className="lp-btn discord" label="Discordで進み具合を見る" color="white" />
                <Link className="lp-btn" to="/tools">ツール一覧へ</Link>
              </div>
            </div>
            <ol className="lp-tractis-flow" aria-label="TrACTIS の流れ">
              {FLOW.map(step => (
                <li key={step.label} className={step.main ? "is-main" : undefined}>
                  <b>{step.label}</b>
                  <small>{step.sub}</small>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-head">
          <p className="lp-eyebrow">Steps</p>
          <h2>6つの手順で、ACTIS へ</h2>
        </div>
        <ol className="tl-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="tl-step-no">{index + 1}</span>
              <b>{step.title}</b>
              <small>{step.text}</small>
            </li>
          ))}
        </ol>
      </section>

      <section className="lp-section">
        <div className="lp-head">
          <p className="lp-eyebrow">Preview</p>
          <h2>画面イメージ</h2>
          <p className="tl-lead">構想段階のイメージです。実際の画面とは変わることがあります。駅名や時刻は架空のサンプルです。</p>
        </div>
        <div className="tl-preview">
          <div className="tl-preview-tabs" role="tablist" aria-label="画面の切り替え">
            {PREVIEWS.map((item, index) => (
              <button
                type="button"
                role="tab"
                aria-selected={index === active}
                className={index === active ? "is-on" : undefined}
                key={item.src}
                onClick={() => setActive(index)}
              >
                <span>{index + 1}</span>{item.title}
              </button>
            ))}
          </div>
          <figure className="tl-preview-frame">
            <img src={preview.src} alt={`TrACTIS の画面イメージ：${preview.title}`} width="1600" height="1000" />
          </figure>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-head">
          <p className="lp-eyebrow">Policy</p>
          <h2>大事にしていること</h2>
        </div>
        <div className="lp-tractis-points tl-points">
          {POINTS.map(point => (
            <div key={point.title}>
              <span className="lp-feature-icon"><Icon name={point.icon} size={20} /></span>
              <b>{point.title}</b>
              <small>{point.text}</small>
            </div>
          ))}
        </div>
        <p className="tl-note tl-oud2">
          OuDiaSecond の .oud2 なら番線・運用が入っているので、TrACTIS を通さず <Link to="/upload">ACTIS にそのままアップロード</Link>できます。
        </p>
      </section>
    </ToolsChrome>
  )
}

export default TrActis
