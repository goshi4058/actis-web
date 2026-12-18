// 編成表: 形式（系列）と編成を管理し、運用一覧で運用に割り当てる
import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import PageHead from "../components/shell/PageHead.jsx"
import Icon from "../components/shell/Icon.jsx"
import { useDataset } from "../context/DatasetContext"
import { datasetSiblings } from "../components/shell/navConfig"
import { useFleet } from "../fleet/useFleet"
import {
  SERIES_COLORS, carNumbers, manualCars, duplicateFormations, formationList, formationNumber,
  newId, nextOrdinal, sortedSeries, variantsOf,
} from "../fleet/fleetModel"
import "./Fleet.css"

function defaultPositions(cars, start = 1000) {
  return Array.from({ length: cars }, (_, index) => ({
    type: index === 0 || index === cars - 1 ? "クハ" : "モハ",
    base: start + index * 100,
  }))
}

function blankSeries(order) {
  return {
    name: "",
    color: SERIES_COLORS[order % SERIES_COLORS.length],
    numbering: "first",
    step: 1,
    order,
    variants: { [newId("v")]: { cars: 6, positions: defaultPositions(6) } },
  }
}

// ---- 形式の編集 ----
function SeriesEditor({ seriesId, initial, hasFormations, onSave, onDelete, onClose }) {
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(initial)))
  const variants = variantsOf(draft)
  const [tab, setTab] = useState(variants[0]?.id || "")
  const current = variants.find(variant => variant.id === tab) || variants[0] || null
  const [busy, setBusy] = useState(false)

  const setVariant = (id, patch) => setDraft(value => ({ ...value, variants: { ...value.variants, [id]: { ...value.variants[id], ...patch } } }))
  const setCars = (id, cars) => {
    const count = Math.max(1, Math.min(20, Number(cars) || 1))
    const old = draft.variants[id].positions || []
    const positions = Array.from({ length: count }, (_, index) => old[index] || { type: "モハ", base: (Number(old[0]?.base) || 1000) + index * 100 })
    setVariant(id, { cars: count, positions })
  }
  const setPosition = (id, index, patch) => {
    const positions = [...(draft.variants[id].positions || [])]
    positions[index] = { ...positions[index], ...patch }
    setVariant(id, { positions })
  }
  const addVariant = () => {
    const id = newId("v")
    const cars = Math.max(2, (Number(current?.cars) || 6) - 2)
    setDraft(value => ({ ...value, variants: { ...value.variants, [id]: { cars, positions: defaultPositions(cars, (Number(current?.positions?.[0]?.base) || 1000) + 1000) } } }))
    setTab(id)
  }
  const removeVariant = id => {
    if (variants.length <= 1) return
    setDraft(value => {
      const next = { ...value.variants }
      delete next[id]
      return { ...value, variants: next }
    })
    setTab(variants.find(variant => variant.id !== id)?.id || "")
  }

  const save = async () => {
    if (!draft.name.trim()) {
      window.alert("形式の名前を入れてください（例 1000系）")
      return
    }
    setBusy(true)
    try {
      await onSave(draft)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ax-card fl-editor">
      <div className="ax-card-head"><h2>{seriesId ? "形式を編集" : "形式を追加"}</h2></div>
      <div className="fl-editor-body">
        <div className="fl-form">
          <label>形式の名前<input className="fl-input" value={draft.name} placeholder="1000系" onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
          <label>
            編成番号の付け方
            <select className="fl-input" value={draft.numbering} onChange={event => setDraft({ ...draft, numbering: event.target.value })}>
              <option value="first">1号車の番号＋F</option>
              <option value="last">最後の号車の番号＋F</option>
            </select>
          </label>
          <label>
            番号の増え方
            <select className="fl-input" value={draft.step} onChange={event => setDraft({ ...draft, step: Number(event.target.value) })}>
              <option value={1}>1編成ごとに +1</option>
              <option value={2}>1編成ごとに +2</option>
            </select>
          </label>
          <div className="fl-colors" role="group" aria-label="形式の色">
            {SERIES_COLORS.map(color => (
              <button type="button" key={color} className={draft.color === color ? "on" : ""} style={{ background: color }} onClick={() => setDraft({ ...draft, color })} aria-label={color} />
            ))}
          </div>
        </div>

        <div className="fl-tabs">
          {variants.map(variant => (
            <button type="button" key={variant.id} className={variant.id === current?.id ? "on" : ""} onClick={() => setTab(variant.id)}>{variant.cars}両</button>
          ))}
          <button type="button" onClick={addVariant}>＋ 両数を追加</button>
        </div>

        {current && (
          <div className="fl-variant">
            <label className="fl-inline">両数<input className="fl-input fl-num" type="number" min="1" max="20" value={current.cars} onChange={event => setCars(current.id, event.target.value)} /></label>
            <table className="fl-positions">
              <thead><tr><th>号車</th><th>車種</th><th>番台</th><th>1編成目</th><th>2編成目</th><th>3編成目</th></tr></thead>
              <tbody>
                {current.positions.map((position, index) => (
                  <tr key={index}>
                    <td>{index + 1}</td>
                    <td><input className="fl-input" value={position.type || ""} onChange={event => setPosition(current.id, index, { type: event.target.value })} aria-label={`${index + 1}号車の車種`} /></td>
                    <td><input className="fl-input fl-num" type="number" value={position.base ?? ""} onChange={event => setPosition(current.id, index, { base: event.target.value === "" ? "" : Number(event.target.value) })} aria-label={`${index + 1}号車の番台`} /></td>
                    {[1, 2, 3].map(ordinal => <td key={ordinal} className="ax-num">{carNumbers(draft, current, { ordinal })[index]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="fl-sub">
              編成番号: {[1, 2, 3].map(ordinal => formationNumber(draft, current, { ordinal })).join("・")} …
              {variants.length > 1 && <button type="button" className="fl-link danger" onClick={() => removeVariant(current.id)}>この両数を消す</button>}
            </p>
          </div>
        )}

        <div className="fl-actions">
          {seriesId && (
            <button type="button" className="ax-btn ghost" disabled={hasFormations || busy} title={hasFormations ? "編成が残っている形式は消せません" : undefined} onClick={onDelete}>形式を消す</button>
          )}
          <span className="fl-spacer" />
          <button type="button" className="ax-btn" onClick={onClose} disabled={busy}>やめる</button>
          <button type="button" className="ax-btn primary" onClick={save} disabled={busy}>保存</button>
        </div>
      </div>
    </section>
  )
}

// ---- 編成の編集 ----
function FormationPanel({ formation, usedBy, onSave, onDelete, onClose }) {
  const [number, setNumber] = useState(formation.number || "")
  const [ordinal, setOrdinal] = useState(formation.ordinal || 1)
  const [depot, setDepot] = useState(formation.depot || "")
  const [note, setNote] = useState(formation.note || "")
  // 1両ごとの手入力（"" の号車は番台から自動）
  const [manual, setManual] = useState(() => manualCars(formation, formation.cars))
  const [busy, setBusy] = useState(false)
  const autoNow = carNumbers(formation.series, formation.variant, { ordinal: Number(ordinal) || 1 })
  const manualCount = manual.filter(Boolean).length

  const setCar = (index, value) => setManual(list => list.map((item, i) => (i === index ? value : item)))

  const save = async () => {
    setBusy(true)
    try {
      // 手で入れた号車だけを { 号車の添字: 車番 } で保存（自動の号車は持たない → 番台や何編成目を変えると付け直される）
      const entries = manual.map((value, index) => [String(index), value.trim()]).filter(([, value]) => value)
      await onSave({
        number: number.trim() || null,
        ordinal: Math.max(1, Number(ordinal) || 1),
        depot: depot.trim() || null,
        note: note.trim() || null,
        carNumbers: entries.length ? Object.fromEntries(entries) : null,
      })
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ax-card fl-panel">
      <div className="ax-card-head"><h2><i className="fl-dot" style={{ background: formation.color }} />{formation.label}</h2></div>
      <div className="fl-editor-body">
        <p className="fl-sub">{formation.series?.name || "形式なし"} · {formation.cars}両</p>
        <div className="fl-form">
          <label>何編成目<input className="fl-input fl-num" type="number" min="1" value={ordinal} onChange={event => setOrdinal(event.target.value)} /></label>
          <label>編成番号<input className="fl-input" value={number} placeholder={`自動（${formationNumber(formation.series, formation.variant, { ordinal: Number(ordinal) || 1, carNumbers: Object.fromEntries(manual.map((value, index) => [index, value]).filter(([, value]) => value)) })}）`} onChange={event => setNumber(event.target.value)} /></label>
          <label>所属<input className="fl-input" value={depot} placeholder="例 織本" onChange={event => setDepot(event.target.value)} /></label>
          <label>メモ<input className="fl-input" value={note} onChange={event => setNote(event.target.value)} /></label>
        </div>
        <div className="fl-cars-head">
          <b>車両番号</b>
          <span className="fl-sub">空欄の号車は番台から自動で付きます。1両ずつ好きな車番を入れられます</span>
        </div>
        <div className="fl-cars">
          {manual.map((value, index) => (
            <label key={index} className={value ? "is-manual" : ""}>
              <small>
                {index + 1}号車
                {value ? <button type="button" className="fl-link" onClick={() => setCar(index, "")} title={`自動（${autoNow[index]}）に戻す`}>自動に戻す</button> : <span className="fl-auto-tag">自動</span>}
              </small>
              <input
                className="fl-input"
                value={value}
                placeholder={autoNow[index]}
                onChange={event => setCar(index, event.target.value)}
                aria-label={`${index + 1}号車の車番（空欄で自動: ${autoNow[index]}）`}
              />
            </label>
          ))}
        </div>
        {manualCount > 0 && (
          <button type="button" className="fl-link" onClick={() => setManual(list => list.map(() => ""))}>
            手入力の {manualCount} 両をすべて自動に戻す
          </button>
        )}
        <div className="fl-used">
          <b>入っている運用</b>
          {usedBy.length ? usedBy.map(item => <span key={item} className="ax-pill">{item}</span>) : <span className="fl-sub">なし（予備）。割り当ては運用一覧で変えられます</span>}
        </div>
        <div className="fl-actions">
          <button type="button" className="ax-btn ghost" onClick={onDelete} disabled={busy}>この編成を消す</button>
          <span className="fl-spacer" />
          <button type="button" className="ax-btn" onClick={onClose} disabled={busy}>閉じる</button>
          <button type="button" className="ax-btn primary" onClick={save} disabled={busy}>保存</button>
        </div>
      </div>
    </section>
  )
}

export default function Fleet() {
  const { datasets, selectedDataset } = useDataset()
  const siblings = useMemo(() => datasetSiblings(datasets, selectedDataset), [datasets, selectedDataset])
  const fleetState = useFleet(selectedDataset, siblings)
  const { fleet, allAssign, save, loading } = fleetState
  const [editing, setEditing] = useState(null) // { seriesId } | { new: true }
  const [selected, setSelected] = useState(null)
  const [message, setMessage] = useState("")

  const series = useMemo(() => sortedSeries(fleet), [fleet])
  const formations = useMemo(() => formationList(fleet), [fleet])
  const duplicates = useMemo(() => duplicateFormations(formations), [formations])

  // 編成ID → 入っている運用（「平日 01」など）
  const usedBy = useMemo(() => {
    const map = new Map()
    const members = siblings.length ? siblings : selectedDataset ? [selectedDataset] : []
    members.forEach(dataset => {
      Object.entries(allAssign?.[dataset.id] || {}).forEach(([key, formationId]) => {
        if (!map.has(formationId)) map.set(formationId, [])
        let name = key
        try { name = decodeURIComponent(key) } catch { /* そのまま */ }
        map.get(formationId).push(members.length > 1 ? `${dataset.diaName || "ダイヤ"} ${name}` : name)
      })
    })
    return map
  }, [allAssign, siblings, selectedDataset])

  const run = async (paths, done) => {
    try {
      await save(paths)
      if (done) setMessage(done)
    } catch (error) {
      setMessage(`保存できませんでした：${error.message}`)
    }
  }

  const addFormation = (seriesItem, variant) => {
    const ordinal = nextOrdinal(fleet, seriesItem.id, variant.id)
    const id = newId("f")
    run({ [`fleet/formations/${id}`]: { seriesId: seriesItem.id, variantId: variant.id, ordinal, createdAt: Date.now() } }, `${formationNumber(seriesItem, variant, { ordinal })} を追加しました`)
  }

  const removeFormation = formation => {
    if (!window.confirm(`${formation.label} を編成表から消します。割り当てていた運用は「編成なし」になります。よろしいですか？`)) return
    const paths = { [`fleet/formations/${formation.id}`]: null }
    Object.entries(fleetState.assign || {}).forEach(([key, id]) => { if (id === formation.id) paths[`assign/${key}`] = null })
    run(paths, `${formation.label} を消しました`)
    setSelected(null)
  }

  if (!selectedDataset) {
    return (
      <div className="fleet-page">
        <PageHead crumbs={["データ"]} title="編成表" />
        <div className="ax-card ax-empty">ダイヤを選ぶと、そのダイヤで使う編成表を作れます。<Link to="/datasets">ダイヤ管理へ</Link></div>
      </div>
    )
  }

  const selectedFormation = formations.find(formation => formation.id === selected) || null

  return (
    <div className="fleet-page">
      <PageHead
        crumbs={["データ"]}
        title="編成表"
        description={`形式ごとに両数と番台を決めて編成を足し、運用一覧で運用に割り当てます。${siblings.length > 1 ? "編成表は同じファイルのダイヤ（平日・休日など）で共通です。" : ""}`}
        actions={<Link className="ax-btn" to="/trains"><Icon name="train" size={16} />運用一覧で割り当てる</Link>}
      />
      {message && <p className="fl-message" role="status">{message}</p>}

      <div className="fl-series">
        {series.map(item => {
          const count = formations.filter(formation => formation.seriesId === item.id).length
          return (
            <section className="ax-card fl-series-card" key={item.id}>
              <div className="fl-series-head">
                <i className="fl-dot" style={{ background: item.color }} />
                <b>{item.name}</b>
                <span className="fl-sub">{count}編成</span>
                <span className="fl-spacer" />
                <button type="button" className="ax-btn sm ghost" onClick={() => setEditing({ seriesId: item.id })}><Icon name="edit" size={14} />編集</button>
              </div>
              {variantsOf(item).map(variant => {
                const ordinal = nextOrdinal(fleet, item.id, variant.id)
                const list = formations.filter(formation => formation.seriesId === item.id && formation.variantId === variant.id)
                return (
                  <div className="fl-variant-row" key={variant.id}>
                    <span><b>{variant.cars}両</b> <span className="fl-sub">{variant.positions[0]?.base ?? ""}番台〜 · {list.length}編成</span></span>
                    <button type="button" className="ax-btn sm" onClick={() => addFormation(item, variant)}>＋ {formationNumber(item, variant, { ordinal })} を追加</button>
                  </div>
                )
              })}
            </section>
          )
        })}
        <button type="button" className="ax-card fl-series-add" onClick={() => setEditing({ new: true })}>
          <Icon name="plus" size={18} />形式を追加
        </button>
      </div>

      {editing && (
        <SeriesEditor
          key={editing.seriesId || "new"}
          seriesId={editing.seriesId || null}
          initial={editing.seriesId ? fleet.series[editing.seriesId] : blankSeries(series.length)}
          hasFormations={Boolean(editing.seriesId && formations.some(formation => formation.seriesId === editing.seriesId))}
          onSave={draft => run({ [`fleet/series/${editing.seriesId || newId("s")}`]: draft }, `形式「${draft.name}」を保存しました`)}
          onDelete={() => {
            if (!window.confirm("この形式を消します。よろしいですか？")) return
            run({ [`fleet/series/${editing.seriesId}`]: null }, "形式を消しました")
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}

      <div className={`fl-main ${selectedFormation ? "with-panel" : ""}`}>
        <section className="ax-card" style={{ overflow: "hidden" }}>
          <div className="ax-toolbar">
            <b>編成</b>
            <span className="count ax-num">{formations.length}編成{duplicates.size > 0 && ` · 番号の重なり ${duplicates.size}`}</span>
          </div>
          {loading ? (
            <div className="ax-empty">読み込み中…</div>
          ) : formations.length === 0 ? (
            <div className="ax-empty">まだ編成がありません。上の「形式を追加」から形式を作り、「＋ ○○F を追加」で編成を足してください。</div>
          ) : (
            <table className="ax-table fl-table">
              <colgroup>
                <col style={{ width: 110 }} /><col style={{ width: 110 }} /><col style={{ width: 60 }} /><col /><col style={{ width: 100 }} /><col style={{ width: 170 }} />
              </colgroup>
              <thead>
                <tr><th>編成番号</th><th>形式</th><th>両数</th><th>車両番号</th><th>所属</th><th>入っている運用</th></tr>
              </thead>
              <tbody>
                {formations.map(formation => (
                  <tr key={formation.id} className={`row ${selected === formation.id ? "sel" : ""} ${duplicates.has(formation.id) ? "dup" : ""}`} onClick={() => setSelected(formation.id)}>
                    <td><b className="ax-num"><i className="fl-dot" style={{ background: formation.color }} />{formation.label}</b></td>
                    <td>{formation.series?.name || "—"}</td>
                    <td className="ax-num">{formation.cars}</td>
                    <td className="fl-numbers ax-num" title={formation.numbers.map((value, index) => (formation.manual[index] ? `${value}（手入力）` : value)).join(" ")}>
                      {formation.numbers.map((value, index) => (
                        <span key={index} className={formation.manual[index] ? "fl-car-manual" : undefined}>{value}{index < formation.numbers.length - 1 ? " " : ""}</span>
                      ))}
                    </td>
                    <td>{formation.depot || ""}</td>
                    <td>{(usedBy.get(formation.id) || []).join("・") || <span className="fl-sub">予備</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {duplicates.size > 0 && <p className="fl-warn">赤い行は、編成番号か車両番号がほかの編成と重なっています。</p>}
        </section>
        {selectedFormation && (
          <FormationPanel
            key={selectedFormation.id}
            formation={selectedFormation}
            usedBy={usedBy.get(selectedFormation.id) || []}
            onSave={patch => run(Object.fromEntries(Object.entries(patch).map(([key, value]) => [`fleet/formations/${selectedFormation.id}/${key}`, value])), "編成を保存しました")}
            onDelete={() => removeFormation(selectedFormation)}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </div>
  )
}

