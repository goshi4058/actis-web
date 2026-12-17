import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { push, ref, serverTimestamp } from "firebase/database"
import { database } from "../../firebase/config"
import Icon from "../../components/shell/Icon.jsx"
import SiteChrome, { CONTACT_EMAIL, DISCORD_URL, usePageTitle } from "../../components/site/SiteChrome.jsx"
import { useAuthUser } from "../../components/shell/useAuthUser.js"
import { useMyContacts } from "../../components/site/useMyContacts.js"
import ContactHistory from "../../components/site/ContactHistory.jsx"
import { notifyContact } from "../../utils/notify.js"
import { CONTACT_CATEGORIES, CONTACT_LIMITS, CONTACT_PATH, EMAIL_PATTERN } from "../../utils/contact.js"
import "./Site.css"

const COOLDOWN_KEY = "actis.contactSentAt"
const COOLDOWN_MS = 60 * 1000

function readLastSent() {
  try {
    return Number(localStorage.getItem(COOLDOWN_KEY) || 0)
  } catch {
    return 0
  }
}

function writeLastSent(value) {
  try {
    localStorage.setItem(COOLDOWN_KEY, String(value))
  } catch {
    // 保存できない環境では無視
  }
}

function Contact() {
  usePageTitle("お問い合わせ | ACTIS")
  const { user, authChecked } = useAuthUser()
  const mine = useMyContacts(user)
  const [params, setParams] = useSearchParams()
  const tab = user && params.get("tab") === "history" ? "history" : "new"
  const openId = params.get("m") || ""
  const unreadCount = mine.items.filter(item => item.unread).length

  const showTab = next => {
    const nextParams = new URLSearchParams()
    if (next === "history") nextParams.set("tab", "history")
    setParams(nextParams, { replace: true })
  }

  const [category, setCategory] = useState("")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [emailTouched, setEmailTouched] = useState(false)
  const [message, setMessage] = useState("")
  const [agree, setAgree] = useState(false)
  const [website, setWebsite] = useState("") // 迷惑投稿よけ（人には見えない欄）
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [sent, setSent] = useState(false)

  // サインイン中でメール欄に触れていなければ、アカウントのメールアドレスを使う
  const emailValue = emailTouched ? email : (email || user?.email || "")
  const trimmedMessage = message.trim()
  const messageOver = message.length > CONTACT_LIMITS.messageMax
  const emailInvalid = emailValue.trim() !== "" && !EMAIL_PATTERN.test(emailValue.trim())
  const canSend = Boolean(category) && trimmedMessage.length >= CONTACT_LIMITS.messageMin && !messageOver && !emailInvalid && agree && !sending

  const submit = async event => {
    event.preventDefault()
    if (!canSend) return
    setError("")

    if (website) {
      // 自動投稿とみなして、送ったふりだけする
      setSent(true)
      return
    }

    const wait = readLastSent() + COOLDOWN_MS - Date.now()
    if (wait > 0) {
      setError(`続けて送信できません。${Math.ceil(wait / 1000)}秒ほど待ってから送ってください。`)
      return
    }

    const payload = {
      category,
      message: trimmedMessage,
      createdAt: serverTimestamp(),
    }
    const trimmedName = name.trim().slice(0, CONTACT_LIMITS.nameMax)
    const trimmedEmail = emailValue.trim()
    if (trimmedName) payload.name = trimmedName
    if (trimmedEmail) payload.email = trimmedEmail
    if (user?.uid) payload.uid = user.uid

    try {
      setSending(true)
      const saved = await push(ref(database, CONTACT_PATH), payload)
      notifyContact(saved.key)
      writeLastSent(Date.now())
      setSent(true)
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (err) {
      console.error("Contact send error:", err)
      setError("送信できませんでした。時間をおいてもう一度試すか、Discord またはメールでご連絡ください。")
    } finally {
      setSending(false)
    }
  }

  const reset = () => {
    setCategory("")
    setMessage("")
    setAgree(false)
    setSent(false)
  }

  return (
    <SiteChrome className="st">
      <section className="st-hero narrow">
        <div className="st-hero-inner">
          <p className="lp-eyebrow">CONTACT</p>
          <h1>お問い合わせ</h1>
          <p className="st-lead">不具合の報告、機能の要望、アカウントやデータの削除などはこちらから。送った内容は運営者（管理者）だけが見られます。</p>
        </div>
      </section>

      <div className="st-body single">
        <div className="st-doc">
          {user && !sent && (
            <div className="st-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "new"} className={tab === "new" ? "active" : ""} onClick={() => showTab("new")}>新しく送る</button>
              <button type="button" role="tab" aria-selected={tab === "history"} className={tab === "history" ? "active" : ""} onClick={() => showTab("history")}>
                これまでのお問い合わせ
                {mine.items.length > 0 && <span className="st-tab-count">{mine.items.length}</span>}
                {unreadCount > 0 && <span className="st-tab-new">返信 {unreadCount}</span>}
              </button>
            </div>
          )}

          {user && tab === "history" && !sent ? (
            <ContactHistory items={mine.items} loaded={mine.loaded} error={mine.error} initialOpenId={openId} />
          ) : sent ? (
            <div className="lp-card st-done">
              <span className="st-done-mark"><Icon name="check" size={26} /></span>
              <h2>送信しました</h2>
              <p>
                お問い合わせありがとうございます。内容を確認して、必要に応じて返信します。フォームからのお問い合わせは、Discord より返信が遅くなることがあります。
                {user
                  ? "返信は、このページの「これまでのお問い合わせ」に届きます（届いたらサイト内でお知らせします）。"
                  : emailValue.trim()
                    ? "返信は、入力していただいたメールアドレスにお送りします。"
                    : "メールアドレスの入力がなかったため、このお問い合わせには返信できません。"}
              </p>
              <div className="st-cta-row">
                {user ? (
                  <button type="button" className="lp-btn primary" onClick={() => { reset(); showTab("history") }}>これまでのお問い合わせを見る</button>
                ) : (
                  <Link className="lp-btn" to="/">トップへ戻る</Link>
                )}
                <button type="button" className="lp-btn" onClick={reset}>別の内容を送る</button>
              </div>
            </div>
          ) : (
            <>
              <p className="st-slow">
                <Icon name="clock" size={18} />
                <span>
                  フォームとメールは、Discord より返信が遅くなります。急ぎの内容や、やりとりが必要な内容は
                  {" "}<a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">公式Discordサーバー</a>{" "}
                  がおすすめです。
                </span>
              </p>

              <form className="lp-card st-form" onSubmit={submit} noValidate>
                <fieldset className="st-field st-cats">
                  <legend>お問い合わせの種類<span className="st-req">必須</span></legend>
                  {CONTACT_CATEGORIES.map(item => (
                    <label className="st-cat" key={item.value}>
                      <input
                        type="radio"
                        name="category"
                        value={item.value}
                        checked={category === item.value}
                        onChange={() => setCategory(item.value)}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </fieldset>

                <label className="st-field">
                  <span>内容<span className="st-req">必須</span></span>
                  <textarea
                    value={message}
                    onChange={event => setMessage(event.target.value)}
                    maxLength={CONTACT_LIMITS.messageMax + 200}
                    placeholder={"どの画面で、何をしたときに、どうなったかを書いていただけると助かります。"}
                    required
                  />
                  <span className={`st-count ${messageOver ? "over" : ""}`}>{message.length} / {CONTACT_LIMITS.messageMax}</span>
                </label>

                <label className="st-field">
                  <span>返信先のメールアドレス<span className="st-opt">任意</span></span>
                  <input
                    type="email"
                    value={emailValue}
                    onChange={event => {
                      setEmailTouched(true)
                      setEmail(event.target.value)
                    }}
                    maxLength={CONTACT_LIMITS.emailMax}
                    autoComplete="email"
                    placeholder="返信が必要な場合に入力してください"
                  />
                  {emailInvalid && <small style={{ color: "#b03a2e" }}>メールアドレスの形式を確認してください。</small>}
                  {authChecked && !user && !emailValue.trim() && (
                    <small>サインインしていない場合、メールアドレスを入力しないと返信できません。</small>
                  )}
                </label>

                <label className="st-field">
                  <span>お名前・ニックネーム<span className="st-opt">任意</span></span>
                  <input
                    type="text"
                    value={name}
                    onChange={event => setName(event.target.value)}
                    maxLength={CONTACT_LIMITS.nameMax}
                    autoComplete="nickname"
                  />
                </label>

                <label className="st-hp" aria-hidden="true">
                  ウェブサイト
                  <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)} />
                </label>

                {user ? (
                  <p className="st-signed">サインイン中のため、ACTIS のユーザーIDも一緒に送られます。返信はこのページの「これまでのお問い合わせ」に届き、サイト内でお知らせします。</p>
                ) : authChecked && (
                  <p className="st-signed">
                    サインインせずに送った場合、返信はメールでお送りします。メールアドレスが未入力だと返信できません。
                    <Link className="st-link" to="/login">サインイン</Link>してから送ると、返信をこのサイトで受け取れます。
                  </p>
                )}

                <label className="st-check">
                  <input type="checkbox" checked={agree} onChange={event => setAgree(event.target.checked)} />
                  <span><Link className="st-link" to="/privacy">プライバシーポリシー</Link>に同意して送信します。</span>
                </label>

                {error && <p className="st-alert" role="alert">{error}</p>}

                <div className="st-form-foot">
                  <button type="submit" className="lp-btn primary" disabled={!canSend}>
                    {sending ? "送信中..." : "送信する"}
                  </button>
                  <span className="st-note" style={{ margin: 0 }}>
                    メールでも受け付けています：<a className="st-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
                  </span>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </SiteChrome>
  )
}

export default Contact
