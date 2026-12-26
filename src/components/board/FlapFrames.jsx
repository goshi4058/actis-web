import { useEffect, useMemo, useState } from "react"
import Flap from "./Flap.jsx"
import { FLAP_BLACK, FLAP_WHITE, flapDeck, frameLabel, withMissing } from "../../utils/flapFrames"

const KINDS = [["type", "種別"], ["dest", "行先"]]

// 表示の設定「パタパタのコマ」。auto: { type: { keys, styles }, dest: { keys, styles } }（ダイヤから作った札）
export default function FlapFrames({ auto, value, onChange }) {
  const [kind, setKind] = useState("type")
  const [text, setText] = useState("")
  const [shown, setShown] = useState("")
  const [turning, setTurning] = useState(false)

  const frames = useMemo(() => (auto ? withMissing(value[kind], auto[kind].keys) : []), [auto, value, kind])
  const used = useMemo(() => new Set(auto?.[kind].keys), [auto, kind])
  const styles = auto?.[kind].styles
  const { deck, labels, styles: painted } = useMemo(() => flapDeck(frames, [], styles), [frames, styles])

  // 見本: 並び順に1枚ずつめくる
  useEffect(() => {
    if (!turning) return
    const id = setInterval(() => setShown(current => deck[(deck.indexOf(current) + 1) % deck.length]), 500)
    return () => clearInterval(id)
  }, [turning, deck])

  const save = next => onChange({ ...value, [kind]: next })
  const edit = (index, patch) => {
    save(frames.map((frame, i) => (i === index ? { ...frame, ...patch } : frame)))
    setShown(frames[index].key)
  }
  const move = (index, delta) => {
    const next = [...frames]
    ;[next[index], next[index + delta]] = [next[index + delta], next[index]]
    save(next)
  }
  const add = label => {
    let n = 1
    while (frames.some(frame => frame.key === `extra:${n}`)) n += 1
    save([...frames, { key: `extra:${n}`, label, extra: true }])
  }
  const addText = () => {
    if (!text.trim()) return
    add(text.trim())
    setText("")
  }

  return (
    <section className="ax-card ds-section">
      <div className="ds-section-head">
        <h2>パタパタのコマ</h2>
        <button type="button" className="ax-btn sm ghost" disabled={!value[kind].length} onClick={() => save([])}>{kind === "type" ? "種別" : "行先"}のコマを既定に戻す</button>
      </div>
      <p className="ds-sub">発車標の「パタパタ」で使う札です。上から順にめくれます。書く文字と色、順番を変えられます。どの列車も使わない飾りのコマ（「団体」「調整中」など）や空白のコマを足すと、めくれる途中に出ます。文字を空にすると、その札は空白になります。</p>
      <div className="ds-tabs" role="group" aria-label="コマの種類">
        {KINDS.map(([key, label]) => <button type="button" key={key} className={kind === key ? "on" : ""} aria-pressed={kind === key} onClick={() => { setKind(key); setShown("") }}>{label}</button>)}
      </div>
      {!auto && <span className="ds-sub">コマを読み込み中…</span>}
      {auto && (
        <>
          <div className="ds-flap-preview">
            <div><Flap value={shown && deck.includes(shown) ? shown : deck[1]} deck={deck} labels={labels} styles={painted} /></div>
            <button type="button" className="ax-btn sm" onClick={() => setTurning(!turning)}>{turning ? "止める" : "めくってみる"}</button>
          </div>
          <ul className="ds-messages">
            {frames.map((frame, index) => {
              const look = painted[frame.key] || {}
              const name = frame.extra ? "飾り" : frame.key
              const changed = frame.label !== undefined || frame.bg || frame.fg
              return (
                <li key={frame.key} className="ds-frame">
                  <span className="ds-frame-name" title={name}>{name}{!frame.extra && !used.has(frame.key) && <small className="ds-sub">（今のダイヤにない）</small>}</span>
                  <input className="ds-input" maxLength={20} value={frame.label ?? frame.key} placeholder="（空白）" aria-label={`${name}のコマの文字`} onChange={event => edit(index, { label: event.target.value })} />
                  <input type="color" value={look.backgroundColor || FLAP_BLACK} aria-label={`${frameLabel(frame) || name}の札の色`} title="札の色" onChange={event => edit(index, { bg: event.target.value })} />
                  <input type="color" value={look.color || FLAP_WHITE} aria-label={`${frameLabel(frame) || name}の文字の色`} title="文字の色" onChange={event => edit(index, { fg: event.target.value })} />
                  <button type="button" className="ax-btn sm ghost" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`${name}を上へ`}>↑</button>
                  <button type="button" className="ax-btn sm ghost" onClick={() => move(index, 1)} disabled={index === frames.length - 1} aria-label={`${name}を下へ`}>↓</button>
                  {frame.extra || !used.has(frame.key)
                    ? <button type="button" className="ax-btn sm ghost" onClick={() => save(frames.filter((_, i) => i !== index))}>消す</button>
                    : <button type="button" className="ax-btn sm ghost" disabled={!changed} onClick={() => save(frames.map((item, i) => (i === index ? { key: item.key } : item)))}>戻す</button>}
                </li>
              )
            })}
          </ul>
          <div className="ds-add">
            <input className="ds-input" value={text} maxLength={20} placeholder="飾りのコマを追加（例: 団体、調整中）" aria-label="追加する飾りのコマの文字" onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) addText() }} />
            <button type="button" className="ax-btn sm" onClick={addText} disabled={!text.trim()}>追加</button>
          </div>
          <div className="ds-presets">
            <button type="button" className="ds-chip" onClick={() => add("")}>＋ 空白のコマ</button>
          </div>
        </>
      )}
    </section>
  )
}
