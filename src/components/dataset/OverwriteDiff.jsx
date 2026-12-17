// 上書きアップロードの差分（追加・削除・時刻などが変わった列車）
import { useState } from "react"
import "./OverwriteDiff.css"

const SHOW = 6

function List({ items, render }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const shown = open ? items : items.slice(0, SHOW)
  return (
    <>
      <ul>{shown.map((item, index) => <li key={index}>{render(item)}</li>)}</ul>
      {items.length > SHOW && (
        <button type="button" className="ax-diff-more" onClick={() => setOpen(!open)}>
          {open ? "たたむ" : `ほか ${items.length - SHOW} 本を見る`}
        </button>
      )}
    </>
  )
}

export default function OverwriteDiff({ diff }) {
  if (!diff) return null
  if (diff.loading) return <p className="ax-diff-note">今のダイヤとの違いを調べています…</p>
  if (diff.error) return <p className="ax-diff-note">今のダイヤとの違いを調べられませんでした（{diff.error}）。</p>

  return (
    <div className="ax-diff">
      <b className="ax-diff-title">今のダイヤとの違い</b>
      {diff.entries.map(entry => {
        const same = !entry.isNew && !entry.added.length && !entry.removed.length && !entry.changed.length
        return (
          <div className="ax-diff-entry" key={entry.datasetId}>
            {diff.entries.length > 1 && <div className="ax-diff-label">{entry.label}{entry.isNew && "（新しく追加）"}</div>}
            {entry.isNew ? (
              <p className="ax-diff-note">新しいダイヤとして {entry.added.length} 本を追加します。</p>
            ) : same ? (
              <p className="ax-diff-note">列車の内容は変わりません。</p>
            ) : (
              <>
                <div className="ax-diff-counts">
                  <span className="add">追加 {entry.added.length}</span>
                  <span className="del">削除 {entry.removed.length}</span>
                  <span className="chg">変更 {entry.changed.length}</span>
                </div>
                {entry.added.length > 0 && (
                  <div className="ax-diff-block add"><small>追加される列車</small><List items={entry.added} render={item => item} /></div>
                )}
                {entry.removed.length > 0 && (
                  <div className="ax-diff-block del"><small>なくなる列車</small><List items={entry.removed} render={item => item} /></div>
                )}
                {entry.changed.length > 0 && (
                  <div className="ax-diff-block chg">
                    <small>変わる列車</small>
                    <List
                      items={entry.changed}
                      render={item => (
                        <>
                          <b>{item.label}</b>
                          <span>{item.changes.slice(0, 4).join("、")}{item.changes.length > 4 ? ` ほか ${item.changes.length - 4} か所` : ""}</span>
                        </>
                      )}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
