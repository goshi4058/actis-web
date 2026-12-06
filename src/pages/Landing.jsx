import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import Icon from "../components/shell/Icon.jsx"
import DiscordSymbol from "../components/brand/DiscordSymbol.jsx"
import { useAuthUser } from "../components/shell/useAuthUser.js"
import "./Landing.css"

const DISCORD_URL = "https://discord.gg/d6wh6KtYB4"

const FEATURES = [
  { path: "/board", icon: "board", title: "駅発車標", text: "フルカラー／3色LEDの発車標。停車駅や待避・接続の案内も流れます。" },
  { path: "/timetable", icon: "clock", title: "駅時刻表", text: "駅に貼ってあるような時刻表を、種別ごとに色分けして表示します。" },
  { path: "/trains", icon: "train", title: "運用一覧", text: "運用番号ごとに、どの列車がどうつながっているかを一覧できます。" },
  { path: "/trains", icon: "staff", title: "スタフ", text: "運転士用の時刻表。秒単位の時刻、待避・接続、乗務員交代まで。運用一覧から開けます。" },
  { path: "/diagram", icon: "chart", title: "ダイヤグラム", text: "列車運行図で1日のダイヤを俯瞰。線の傾きで速さや待避がひと目でわかります。" },
  { path: "/datasets", icon: "share", title: "共有URL", text: "URLを送るだけで、ログインしていない人にもダイヤを見てもらえます。" },
]

const STEPS = [
  { title: "OuDia でダイヤを作る", text: "OuDiaSecond で作ったダイヤを .oud2 形式で保存します。" },
  { title: "ACTIS にアップロード", text: "Discord・Google・メールでサインインして、ファイルを選ぶだけ。" },
  { title: "見る・配る", text: "発車標・時刻表・スタフがすぐに使えます。共有URLでみんなにも。" },
]

const AUDIENCES = [
  { icon: "chart", title: "OuDia でダイヤを組んでいる人", text: "作ったダイヤを、発車標やスタフの形で眺められます。" },
  { icon: "route", title: "架空鉄道を作っている人", text: "自分の路線の時刻表や発車標を、URLひとつで見せられます。" },
  { icon: "train", title: "ゲームで鉄道を運行している人", text: "Roblox などの運転会で、乗務員にスタフを共有URLで配れます。" },
]

// TrACTIS（旧 OuDia の .oud を ACTIS で使えるようにする補完ツール。開発中）
const TRACTIS_FLOW = [
  { label: ".oud", sub: "旧 OuDia のダイヤ" },
  { label: "TrACTIS", sub: "番線・運用を補う", main: true },
  { label: "ACTIS", sub: "発車標・時刻表・スタフ" },
]

const TRACTIS_POINTS = [
  { icon: "station", title: "番線を提案", text: "列車の止まり方から、駅に必要な線の数を推測。番線の割り当てまで自動で行うので、あとは手直しするだけです。" },
  { icon: "train", title: "運用をつなぐ", text: "折り返しから運用のつながりを推測して、運番を付けます。違うところは画面で直せます。" },
  { icon: "shield", title: "手元だけでも使える", text: "サインインなし・ブラウザの中だけで作業できます。終わったらボタンひとつで ACTIS へ。設定はファイルに書き出して次回も使えます。" },
]

const FAQ = [
  { q: "サインインしないと使えませんか？", a: "自分のダイヤをアップロードして使うにはサインインが必要です。Discord・Google・メールアドレスでサインインできます。共有URLで送られてきたダイヤは、サインインしなくても見られます。" },
  { q: "どのファイルに対応していますか？", a: "OuDiaSecond の .oud2 ファイルです。旧 OuDia の .oud には、開発中の TrACTIS で対応する予定です。" },
  { q: "アップロードしたダイヤは公開されますか？", a: "されません。共有URLを発行したダイヤだけが、そのURLを知っている人に見えるようになります。" },
  { q: "質問や要望はどこに送ればいいですか？", a: "公式Discordサーバーで受け付けています。" },
]

// 発車標のイメージ（サンプル路線「ACTIS本線」の中央駅・30分ごとのパターン）
const PATTERN = [
  { kind: "普通", cls: "local", minute: 0 },
  { kind: "急行", cls: "express", minute: 4 },
  { kind: "快速", cls: "rapid", minute: 14 },
]

function boardTrain(n) {
  const slot = Math.floor(n / PATTERN.length)
  const item = PATTERN[n % PATTERN.length]
  const total = 10 * 60 + slot * 30 + item.minute
  const hour = Math.floor(total / 60) % 24
  const minute = String(total % 60).padStart(2, "0")
  return { n, ...item, time: `${hour}:${minute}` }
}

function prefersReducedMotion() {
  return typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

function BoardMock() {
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    if (prefersReducedMotion()) {
      return undefined
    }
    const timer = setInterval(() => setOffset(value => value + 1), 3600)
    return () => clearInterval(timer)
  }, [])

  const rows = []
  for (let n = Math.max(0, offset - 1); n < offset + 3; n += 1) {
    rows.push(boardTrain(n))
  }

  return (
    <div className="lp-board" aria-label="発車標の表示例">
      <div className="lp-board-head">
        <span>中央　1番線</span>
        <span>北山方面</span>
      </div>
      <div className="lp-board-cols" aria-hidden="true">
        <span>種別</span><span>発車</span><span>行先</span>
      </div>
      <ul className="lp-board-rows">
        {rows.map(train => (
          <li key={train.n} className={train.n < offset ? "leaving" : ""}>
            <span className={`lp-kind ${train.cls}`}>{train.kind}</span>
            <span className="lp-time">{train.time}</span>
            <span className="lp-dest">北山</span>
          </li>
        ))}
      </ul>
      <div className="lp-board-ticker" aria-hidden="true">
        <span>普通 北山行きは、西川で急行の待ち合わせをします。　　本日も ACTIS本線をご利用いただきありがとうございます。</span>
      </div>
    </div>
  )
}

// 画面に入った要素をふわっと表示する
function useReveal(rootRef) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) {
      return undefined
    }
    const targets = root.querySelectorAll("[data-reveal]")
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      targets.forEach(el => el.classList.add("is-in"))
      return undefined
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in")
          observer.unobserve(entry.target)
        }
      })
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 })
    targets.forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [rootRef])
}

// ---------- 開いたときのイントロ（A → CTIS → 正式名称 → フェードアウト） ----------
const INTRO_PARTS = ["a", "c", "t", "i", "s", "tagline"]
const INTRO_SRC = name => `/brand/intro/${name}.webp`
const INTRO_LEAVE_AT = 2700
const INTRO_FADE_MS = 650
let introPlayedThisLoad = false

function preloadIntro(timeoutMs) {
  const loads = INTRO_PARTS.map(name => new Promise(resolve => {
    const img = new Image()
    img.onload = resolve
    img.onerror = resolve
    img.src = INTRO_SRC(name)
  }))
  const timeout = new Promise(resolve => setTimeout(resolve, timeoutMs))
  return Promise.race([Promise.all(loads), timeout])
}

function useIntro() {
  const [phase, setPhase] = useState(() => (
    !introPlayedThisLoad && !prefersReducedMotion() ? "loading" : "done"
  ))
  const timers = useRef([])

  const finish = useCallback(() => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setPhase(current => (current === "done" ? current : "leaving"))
    timers.current.push(setTimeout(() => setPhase("done"), INTRO_FADE_MS))
  }, [])

  useEffect(() => {
    if (phase !== "loading") {
      return undefined
    }
    introPlayedThisLoad = true
    let cancelled = false
    preloadIntro(1500).then(() => {
      if (cancelled) {
        return
      }
      setPhase("play")
      timers.current.push(setTimeout(finish, INTRO_LEAVE_AT))
    })
    return () => {
      cancelled = true
    }
    // 開いたときに1回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  useEffect(() => {
    if (phase === "done") {
      return undefined
    }
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = "hidden"
    return () => {
      root.style.overflow = previous
    }
  }, [phase])

  return { phase, skip: finish }
}

function Intro({ phase, onSkip }) {
  useEffect(() => {
    const onKey = () => onSkip()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onSkip])

  return (
    <div className={`lp-intro is-${phase}`} onClick={onSkip} aria-hidden="true">
      <div className="lp-intro-logo">
        {INTRO_PARTS.map(name => (
          <img key={name} className={`lp-intro-part part-${name}`} src={INTRO_SRC(name)} alt="" width="900" height="185" />
        ))}
      </div>
      <span className="lp-intro-skip">クリックでスキップ</span>
    </div>
  )
}

function DiscordLink({ className = "", label = "Discord", color = "blurple" }) {
  return (
    <a className={className} href={DISCORD_URL} target="_blank" rel="noopener noreferrer">
      <DiscordSymbol color={color} height={15} />
      <span>{label}</span>
    </a>
  )
}

function Landing() {
  const rootRef = useRef(null)
  const { user, authChecked } = useAuthUser()
  const { phase: introPhase, skip: skipIntro } = useIntro()
  useReveal(rootRef)

  useEffect(() => {
    const previous = document.title
    document.title = "ACTIS — OuDia のダイヤを、発車標・時刻表・スタフに"
    return () => { document.title = previous }
  }, [])

  const signedIn = authChecked && Boolean(user)

  return (
    <div className={`lp ${introPhase === "loading" || introPhase === "play" ? "is-intro" : ""}`} ref={rootRef}>
      {introPhase !== "done" && <Intro phase={introPhase} onSkip={skipIntro} />}
      <header className="lp-nav">
        <Link to="/" className="lp-logo" aria-label="ACTIS トップ">
          <img className="lp-logo-word" src="/brand/actis-wordmark.png" alt="ACTIS" width="520" height="86" />
          <img className="lp-logo-mark" src="/brand/actis-mark.png" alt="ACTIS" width="240" height="92" />
        </Link>
        <nav className="lp-nav-links" aria-label="ページ内リンク">
          <a href="#features">できること</a>
          <a href="#how">使い方</a>
          <Link to="/tools/tractis">TrACTIS</Link>
          <a href="#faq">よくある質問</a>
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

      <section className="lp-hero">
        <div className="lp-hero-bg" aria-hidden="true">
          <div className="lp-grid" />
          <div className="lp-glow" />
          <div className="lp-rail">
            <span className="lp-rail-line" />
            {[0, 1, 2, 3, 4, 5].map(i => <i key={i} style={{ left: `${8 + i * 16.8}%` }} />)}
            <b className="lp-rail-train" />
          </div>
        </div>

        <div className="lp-hero-inner">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow lp-in" style={{ "--d": "0ms" }}>Advanced Crew &amp; Train Information System</p>
            <h1 className="lp-in" style={{ "--d": "80ms" }}>
              <span className="lp-line">OuDia のダイヤを、</span><br />
              <span className="lp-line lp-grad">そのまま駅と運転台へ。</span>
            </h1>
            <p className="lp-lead lp-in" style={{ "--d": "160ms" }}>
              ACTIS は、OuDiaSecond で作ったダイヤ（.oud2）から、駅の発車標や時刻表、乗務員のスタフや行路をつくる Web サービスです。インストールはいりません。
            </p>
            <div className="lp-cta lp-in" style={{ "--d": "240ms" }}>
              <Link className="lp-btn primary" to="/dashboard">
                ダッシュボードを開く<Icon name="chevRight" size={16} />
              </Link>
              <Link className="lp-btn" to="/upload">
                <Icon name="upload" size={16} />OUD2をアップロード
              </Link>
            </div>
            <p className="lp-note lp-in" style={{ "--d": "320ms" }}>
              Discord・Google・メールアドレスでサインインして、すぐに使い始められます。
            </p>
          </div>

          <div className="lp-hero-visual lp-in" style={{ "--d": "200ms" }}>
            <BoardMock />
            <span className="lp-visual-link">発車標の表示イメージ</span>
          </div>
        </div>
      </section>

      <section className="lp-section" id="features">
        <div className="lp-head" data-reveal>
          <p className="lp-eyebrow">Features</p>
          <h2>ダイヤを入れたら、すぐ使える画面</h2>
        </div>
        <div className="lp-features">
          {FEATURES.map((feature, index) => (
            <Link
              className="lp-card lp-feature"
              to={feature.path}
              key={feature.path}
              data-reveal
              style={{ "--d": `${index * 60}ms` }}
            >
              <span className="lp-feature-icon"><Icon name={feature.icon} size={20} /></span>
              <b>
                {feature.title}
                {feature.tag && <em>{feature.tag}</em>}
              </b>
              <small>{feature.text}</small>
              <span className="lp-feature-go"><Icon name="chevRight" size={14} /></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="lp-section" id="how">
        <div className="lp-head" data-reveal>
          <p className="lp-eyebrow">How it works</p>
          <h2>使い方は3ステップ</h2>
        </div>
        <ol className="lp-steps" data-reveal>
          {STEPS.map((step, index) => (
            <li key={step.title} style={{ "--d": `${index * 140}ms` }}>
              <span className="lp-step-no">{index + 1}</span>
              <b>{step.title}</b>
              <small>{step.text}</small>
            </li>
          ))}
        </ol>
      </section>

      <section className="lp-section">
        <div className="lp-head" data-reveal>
          <p className="lp-eyebrow">For you</p>
          <h2>こんな人に</h2>
        </div>
        <div className="lp-audience">
          {AUDIENCES.map((item, index) => (
            <div className="lp-card lp-aud" key={item.title} data-reveal style={{ "--d": `${index * 80}ms` }}>
              <span className="lp-feature-icon"><Icon name={item.icon} size={20} /></span>
              <b>{item.title}</b>
              <small>{item.text}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-section" id="tractis">
        <div className="lp-head" data-reveal>
          <p className="lp-eyebrow">Tools</p>
          <h2>旧 OuDia の .oud も、<span className="lp-nowrap">ACTIS へ。</span></h2>
        </div>
        <div className="lp-tractis" data-reveal>
          <div className="lp-tractis-top">
            <div className="lp-tractis-copy">
              <div className="lp-tractis-brand">
                <img src="/brand/tractis-logo.png" alt="TrACTIS — Transfer for ACTIS" width="1200" height="254" />
                <span className="lp-tractis-badge">開発中</span>
              </div>
              <p>
                TrACTIS（Transfer for ACTIS）は、旧 OuDia の .oud ファイルを ACTIS で使えるようにする補完ツールです。旧 OuDia にない番線や運用のつながりを補って、発車標やスタフまでそのまま使えるようにします。
              </p>
            </div>
            <ol className="lp-tractis-flow" aria-label="TrACTIS の流れ">
              {TRACTIS_FLOW.map(step => (
                <li key={step.label} className={step.main ? "is-main" : undefined}>
                  <b>{step.label}</b>
                  <small>{step.sub}</small>
                </li>
              ))}
            </ol>
          </div>
          <div className="lp-tractis-points">
            {TRACTIS_POINTS.map(point => (
              <div key={point.title}>
                <span className="lp-feature-icon"><Icon name={point.icon} size={20} /></span>
                <b>{point.title}</b>
                <small>{point.text}</small>
              </div>
            ))}
          </div>
          <div className="lp-tractis-more">
            <p className="lp-tractis-note">
              公開までもう少しお待ちください。進み具合は公式Discordでお知らせします。
            </p>
            <Link className="lp-btn" to="/tools/tractis">TrACTIS について詳しく<Icon name="chevRight" size={16} /></Link>
          </div>
        </div>
      </section>

      <section className="lp-section lp-faq-wrap" id="faq">
        <div className="lp-head" data-reveal>
          <p className="lp-eyebrow">FAQ</p>
          <h2>よくある質問</h2>
        </div>
        <div className="lp-faq" data-reveal>
          {FAQ.map(item => (
            <details key={item.q}>
              <summary>
                {item.q}
                <span className="lp-faq-mark" aria-hidden="true" />
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-final" data-reveal>
        <img className="lp-final-mark" src="/brand/actis-mark.png" alt="" width="240" height="92" />
        <h2>自分のダイヤで、はじめよう。</h2>
        <p>OUD2 をアップロードすれば、ACTIS のすべての画面が自分の路線になります。</p>
        <div className="lp-cta center">
          {signedIn ? (
            <Link className="lp-btn primary" to="/dashboard">ダッシュボードを開く<Icon name="chevRight" size={16} /></Link>
          ) : (
            <Link className="lp-btn primary" to="/login">サインイン<Icon name="chevRight" size={16} /></Link>
          )}
          <Link className="lp-btn" to="/upload"><Icon name="upload" size={16} />OUD2をアップロード</Link>
          <DiscordLink className="lp-btn discord" label="Discordサーバーに参加" color="white" />
        </div>
      </section>

      <footer className="lp-footer">
        <img className="lp-footer-logo" src="/brand/actis-logo.png" alt="ACTIS — Advanced Crew & Train Information System" width="900" height="185" />
        <nav aria-label="フッター">
          <Link to="/dashboard">ダッシュボード</Link>
          <Link to="/upload">アップロード</Link>
          <Link to="/tools">ツール</Link>
          <Link to="/updates">アップデート履歴</Link>
          <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">公式Discord</a>
          <Link to="/contact">お問い合わせ</Link>
          <Link to="/privacy">プライバシーポリシー</Link>
          <Link to="/terms">利用規約</Link>
        </nav>
        <span>© 2026 ACTIS / goshi4058</span>
      </footer>
    </div>
  )
}

export default Landing
