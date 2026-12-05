import Icon from "../../components/shell/Icon.jsx"
import DiscordSymbol from "../../components/brand/DiscordSymbol.jsx"
import { Link } from "react-router-dom"
import SiteChrome, { CONTACT_EMAIL, DISCORD_URL, usePageTitle } from "../../components/site/SiteChrome.jsx"
import "./Site.css"

// 利用規約・プライバシーポリシーの共通レイアウト（目次＋本文）
export default function LegalPage({ eyebrow, title, lead, dates, summary, articles }) {
  usePageTitle(`${title} | ACTIS`)

  return (
    <SiteChrome className="st">
      <section className="st-hero">
        <div className="st-hero-inner">
          <p className="lp-eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="st-lead">{lead}</p>
          <ul className="st-dates">
            {dates.map(item => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </section>

      <div className="st-body">
        <nav className="st-toc" aria-label="目次">
          <p>CONTENTS</p>
          <ol>
            {articles.map(article => (
              <li key={article.id}>
                <a href={`#${article.id}`}>{article.num} {article.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="st-doc">
          {summary && (
            <div className="lp-card st-summary">
              <h2>かんたんにまとめると</h2>
              <ul>
                {summary.map(item => <li key={item}>{item}</li>)}
              </ul>
              <p className="st-note">正式な内容は、下の本文のとおりです。</p>
            </div>
          )}

          {articles.map(article => (
            <section className="st-article" id={article.id} key={article.id}>
              <h2><span className="st-num">{article.num}</span>{article.title}</h2>
              {article.body}
            </section>
          ))}
        </div>
      </div>
    </SiteChrome>
  )
}

// お問い合わせ先（Discord・フォーム・メール）
export function ContactList() {
  return (
    <div className="st-contacts">
      <a className="lp-card st-contact" href={DISCORD_URL} target="_blank" rel="noopener noreferrer">
        <span className="st-contact-icon discord"><DiscordSymbol color="white" height={14} /></span>
        <div>
          <strong>公式Discordサーバー</strong>
          <span>discord.gg/d6wh6KtYB4</span>
        </div>
        <em>いちばん早く対応できます</em>
      </a>
      <Link className="lp-card st-contact" to="/contact">
        <span className="st-contact-icon"><Icon name="edit" size={18} /></span>
        <div>
          <strong>お問い合わせフォーム</strong>
          <span>Discordアカウントがなくても送れます</span>
        </div>
      </Link>
      <a className="lp-card st-contact" href={`mailto:${CONTACT_EMAIL}`}>
        <span className="st-contact-icon"><Icon name="mail" size={18} /></span>
        <div>
          <strong>メール</strong>
          <span>{CONTACT_EMAIL}</span>
        </div>
      </a>
    </div>
  )
}
