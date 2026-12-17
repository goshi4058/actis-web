// OUD2 チェッカーの結果表示（OUD2アップロード・TrACTIS で共通）
import { useState } from "react"
import { CHECK_LABELS } from "../../checker/oud2Checker"
import "./CheckerReport.css"

const LEVEL_LABEL = { error: "要修正", warn: "確認", info: "情報" }
const LEVEL_ORDER = { error: 0, warn: 1, info: 2 }
const SHOW = 4

export default function CheckerReport({ result, title = "ファイルのチェック" }) {
  const [openCodes, setOpenCodes] = useState({})
  if (!result) return null
  const { issues, counts } = result

  if (!issues.length) {
    return (
      <div className="ax-check ax-check-ok">
        <b>{title}</b>
        <span>気になるところは見つかりませんでした。</span>
      </div>
    )
  }

  const groups = new Map()
  ;[...issues]
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
    .forEach(issue => {
      const key = `${issue.level}|${issue.code}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(issue)
    })

  return (
    <div className="ax-check">
      <div className="ax-check-head">
        <b>{title}</b>
        {counts.error > 0 && <span className="ax-check-pill error">要修正 {counts.error}</span>}
        {counts.warn > 0 && <span className="ax-check-pill warn">確認 {counts.warn}</span>}
        {counts.info > 0 && <span className="ax-check-pill info">情報 {counts.info}</span>}
      </div>
      <p className="ax-check-note">アップロードはこのままでもできます。要修正のものは OuDia 側で直してから上げると安心です。</p>
      {[...groups.entries()].map(([key, list]) => {
        const [level, code] = key.split("|")
        const open = openCodes[key]
        const shown = open ? list : list.slice(0, SHOW)
        return (
          <div className={`ax-check-group ${level}`} key={key}>
            <div className="ax-check-group-head">
              <span className={`ax-check-pill ${level}`}>{LEVEL_LABEL[level]}</span>
              <b>{CHECK_LABELS[code] || code}</b>
              <small>{list.length}件</small>
            </div>
            <ul>
              {shown.map((issue, index) => <li key={index}>{issue.message}</li>)}
            </ul>
            {list.length > SHOW && (
              <button type="button" className="ax-check-more" onClick={() => setOpenCodes(current => ({ ...current, [key]: !open }))}>
                {open ? "たたむ" : `ほか ${list.length - SHOW} 件を見る`}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
