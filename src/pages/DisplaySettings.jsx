// 表示の設定: 発車標の文面（最下段の案内・ご案内のテンプレート）とスタフの文面（待避などの書き方・特記事項）
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import PageHead from "../components/shell/PageHead.jsx"
import { useDataset } from "../context/DatasetContext"
import { datasetSiblings } from "../components/shell/navConfig"
import { saveDatasetField } from "../utils/displaySettings"
import { DEFAULT_GUIDE, DEFAULT_TEMPLATES, GUIDE_PARTS, GUIDE_SPEED_MAX, GUIDE_SPEED_MIN, PRESET_MESSAGES, TEMPLATE_FIELDS, fillText, guideOf, templatesOf, tickerOf } from "../utils/boardText"
import { buildSegments, lineOfTrain } from "../utils/branchLines"
import { pathBetween, routesOf } from "../utils/boardRoutes"
import { hiddenStations, isHiddenStation, isOperationalName, passengerTrain, setStationHidden, stationSettingsOf } from "../utils/passengerStations"
import FlapFrames from "../components/board/FlapFrames.jsx"
import { flapFramesOf } from "../utils/flapFrames"
import { destination, flapTypeStyles, isNonRevenue } from "../utils/boardColor"
import { useDataSource } from "../data/dataSource"
import { STAFF_DEFAULTS, STAFF_PRESETS, fillStaffText, staffSettingsOf } from "../utils/staffText"
import "./DisplaySettings.css"

// ダイヤの路線（駅の並び）と列車。読み込むまでは null
function useLineData(datasetId) {
  const source = useDataSource()
  const [data, setData] = useState(null)
  useEffect(() => {
    let stop = false
    const rowsOf = snapshot => Object.values((snapshot?.exists() && snapshot.val()) || {}).filter(item => String(item.datasetId) === String(datasetId))
    Promise.all([source.read("lines"), source.read("trains")])
      .then(([lines, trains]) => { if (!stop) setData({ lines: rowsOf(lines), trains: rowsOf(trains) }) })
      .catch(() => { if (!stop) setData({ lines: [], trains: [] }) })
    return () => { stop = true }
  }, [source, datasetId])
  return data
}

// 路線名: 始点と終点の駅を選んで名前を付ける
function RouteSection({ data, stationSettings, value, onChange }) {
  const info = useMemo(() => {
    if (!data) return null
    const hidden = hiddenStations(data.lines.flatMap(line => (line.stations || []).map(station => station?.name || "")), stationSettings)
    const lineOf = new Map(data.trains.map(train => [train, lineOfTrain(train, data.lines)]))
    const lines = data.lines.map(line => ({
      stations: line.stations || [],
      segments: buildSegments(line, data.trains.filter(train => lineOf.get(train) === line).map(train => passengerTrain(train, hidden))),
    }))
    return {
      lines,
      names: [...new Set(lines.flatMap(line => line.stations.map(station => station?.name)).filter(name => name && !isHiddenStation(hidden, name)))],
      // 本線・各支線の端から端まで（追加の候補）
      candidates: lines.flatMap(line => line.segments.ranges.filter(range => range.lo < range.hi).map(range => ({ from: line.stations[range.lo].name, to: line.stations[range.hi].name }))),
    }
  }, [data, stationSettings])

  const edit = (index, patch) => onChange(value.map((route, i) => (i === index ? { ...route, ...patch } : route)))
  const add = route => onChange([...value, { from: "", to: "", name: "", ...route }])
  const unused = (info?.candidates || []).filter(item => !value.some(route => (route.from === item.from && route.to === item.to) || (route.from === item.to && route.to === item.from)))
  const problemOf = route => {
    if (!info || !route.from || !route.to) return ""
    if (route.from === route.to) return "別々の駅を選んでください"
    if (!info.lines.some(line => pathBetween(line.stations, line.segments, route.from, route.to))) return "この2つの駅は線路がつながっていません"
    return ""
  }
  const stationSelect = (route, index, key, label) => (
    <select className="ds-input" aria-label={`${index + 1}番目の路線の${label}`} value={route[key]} onChange={event => edit(index, { [key]: event.target.value })}>
      <option value="">{label}を選ぶ</option>
      {/* 駅名が変わって並びにない駅も、選んだままにしておく */}
      {route[key] && !info.names.includes(route[key]) && <option value={route[key]}>{route[key]}（今のダイヤにない駅）</option>}
      {info.names.map(name => <option key={name} value={name}>{name}</option>)}
    </select>
  )

  return (
    <section className="ax-card ds-section">
      <h2>路線名</h2>
      <p className="ds-sub">始点と終点の駅を選んで、その区間に名前を付けます。発車標の方面の見出しと、乗り換え・直通の案内（<code>{"{路線}"}</code>）に出ます。本線の途中で分けても、支線にまたがってもかまいません。重なったところは短い方の区間の名前になります。</p>
      {!info && <span className="ds-sub">駅を読み込み中…</span>}
      {info && value.length > 0 && (
        <ul className="ds-messages">
          {value.map((route, index) => (
            <li key={index} className="ds-route">
              {stationSelect(route, index, "from", "始点")}
              <span>〜</span>
              {stationSelect(route, index, "to", "終点")}
              <input className="ds-input" value={route.name} placeholder="路線名（例: 本線）" aria-label={`${index + 1}番目の路線名`} onChange={event => edit(index, { name: event.target.value })} />
              <button type="button" className="ax-btn sm ghost" onClick={() => onChange(value.filter((_, i) => i !== index))}>消す</button>
              {problemOf(route) && <span className="ds-error">{problemOf(route)}</span>}
            </li>
          ))}
        </ul>
      )}
      {info && (
        <div className="ds-presets">
          <button type="button" className="ax-btn sm" onClick={() => add({})}>＋ 区間を追加</button>
          {unused.length > 0 && <span className="ds-sub">端から端まで:</span>}
          {unused.map(item => (
            <button type="button" key={`${item.from}-${item.to}`} className="ds-chip" onClick={() => add(item)}>＋ {item.from}〜{item.to}</button>
          ))}
        </div>
      )}
    </section>
  )
}

// 信号場・車庫など、発車標の案内に使わない駅を選ぶ
function StationSection({ data, value, onChange }) {
  const names = data && [...new Set(data.lines.flatMap(line => (line.stations || []).map(station => station?.name)).filter(Boolean))]
  const hidden = hiddenStations(names || [], value)
  const hiddenNames = (names || []).filter(name => isHiddenStation(hidden, name))
  const otherNames = (names || []).filter(name => !isHiddenStation(hidden, name))

  return (
    <section className="ax-card ds-section">
      <h2>案内に使わない駅</h2>
      <p className="ds-sub">信号場や車庫など、お客さまが乗り降りしない駅です。発車標の停車駅・行先・待ち合わせの案内から除き、駅の選択にも出しません。「〇〇信号場」「〇〇車庫」のような名前の駅は自動で入ります。スタフや行路には、これまでどおり出ます。</p>
      <div className="ds-presets">
        {names === null && <span className="ds-sub">駅を読み込み中…</span>}
        {names && !hiddenNames.length && <span className="ds-sub">ありません（すべての駅を案内に使います）</span>}
        {hiddenNames.map(name => (
          <button type="button" key={name} className="ds-chip" title="案内に使う駅に戻す" aria-label={`${name}を案内に使う駅に戻す`} onClick={() => onChange(setStationHidden(value, name, false))}>
            {name}{isOperationalName(name) ? "（自動）" : ""} ×
          </button>
        ))}
      </div>
      {otherNames.length > 0 && (
        <label className="ds-row">
          <span>駅を追加</span>
          <select className="ds-input" style={{ width: "auto" }} value="" onChange={event => { if (event.target.value) onChange(setStationHidden(value, event.target.value, true)) }}>
            <option value="">駅を選ぶ</option>
            {otherNames.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      )}
    </section>
  )
}

// 発車標の設定のカテゴリ
const BOARD_CATEGORIES = [
  { key: "guide", label: "ご案内" },
  { key: "places", label: "路線・駅" },
  { key: "flap", label: "パタパタ" },
  { key: "ticker", label: "最下段に流す案内" },
]

// 書きかけの内容と自動保存はカテゴリを切り替えても続くよう、ここで全カテゴリ分を持つ
function BoardTab({ dataset, onSave, category }) {
  const [templates, setTemplates] = useState(() => templatesOf(dataset?.boardSettings))
  const [ticker, setTicker] = useState(() => tickerOf(dataset?.boardSettings))
  const [newText, setNewText] = useState("")
  const [guide, setGuide] = useState(() => guideOf(dataset?.boardSettings))
  const [stations, setStations] = useState(() => stationSettingsOf(dataset?.boardSettings))
  const [routes, setRoutes] = useState(() => routesOf(dataset?.boardSettings))
  const [flap, setFlap] = useState(() => flapFramesOf(dataset?.boardSettings))
  const lineData = useLineData(dataset?.id)
  // パタパタのコマの元（ダイヤの種別と行先。行先は駅の並び順）
  const flapAuto = useMemo(() => {
    if (!lineData) return null
    const names = lineData.lines.flatMap(line => (line.stations || []).map(station => station?.name || ""))
    const hidden = hiddenStations(names, stations)
    const goals = new Set(lineData.trains.filter(train => !isNonRevenue(train)).map(train => destination(passengerTrain(train, hidden))))
    return {
      type: { keys: lineData.trains.map(train => train.type || train.typeShort || "普通"), styles: flapTypeStyles(lineData.trains) },
      dest: { keys: [...names.filter(name => goals.has(name)), ...goals], styles: {} },
    }
  }, [lineData, stations])
  const moveGuide = (index, delta) => setGuide(current => {
    const order = [...current.order]
    const target = index + delta
    if (target < 0 || target >= order.length) return current
    ;[order[index], order[target]] = [order[target], order[index]]
    return { ...current, order }
  })
  const guidePreview = guide.order
    .filter(item => item.on && !(item.key === "stops" && guide.stopsOnlyAlone))
    .map(item => GUIDE_PARTS.find(part => part.key === item.key)?.sample)
    .filter(Boolean)
    .join(guide.joiner)

  const setTemplate = (key, value) => setTemplates(current => ({ ...current, [key]: value }))
  const setMessage = (index, patch) => setTicker(current => ({ ...current, messages: current.messages.map((item, i) => (i === index ? { ...item, ...patch } : item)) }))
  const moveMessage = (index, delta) => setTicker(current => {
    const list = [...current.messages]
    const target = index + delta
    if (target < 0 || target >= list.length) return current
    ;[list[index], list[target]] = [list[target], list[index]]
    return { ...current, messages: list }
  })
  const removeMessage = index => setTicker(current => ({ ...current, messages: current.messages.filter((_, i) => i !== index) }))
  const addMessage = text => {
    const value = String(text || "").trim()
    if (!value) return
    setTicker(current => ({ ...current, messages: [...current.messages, { text: value, on: true }] }))
  }
  const unusedPresets = PRESET_MESSAGES.filter(text => !ticker.messages.some(item => item.text === text))

  // 保存する中身（変えるたびに自動で保存する）
  const payload = useMemo(() => {
    // 書きかけ（駅か名前が空）の路線は保存しない
    const completeRoutes = routesOf({ routes })
    // 既定と同じテンプレートは保存しない（あとで既定の文を直したときに付いてくるように）
    const changed = Object.fromEntries(Object.entries(templates).filter(([key, value]) => value !== DEFAULT_TEMPLATES[key]))
    return {
      templates: Object.keys(changed).length ? changed : null,
      ticker: { enabled: ticker.enabled, speed: ticker.speed, messages: ticker.messages.filter(item => item.text.trim()) },
      guide: { order: guide.order, stopsOnlyAlone: guide.stopsOnlyAlone, joiner: guide.joiner, speed: guide.speed, terminalMinutes: guide.terminalMinutes },
      routes: completeRoutes.length ? completeRoutes : null,
      stations: stations.hide.length || stations.show.length ? stations : null,
      flap: flap.type.length || flap.dest.length ? flap : null,
    }
  }, [templates, ticker, guide, stations, routes, flap])

  const preview = ticker.messages.filter(item => item.on && item.text.trim()).map(item => item.text.trim()).join("　　　　")

  return (
    <>
      {category === "ticker" && (
      <section className="ax-card ds-section">
        <div className="ds-section-head">
          <h2>最下段に流す案内</h2>
          <label className="ds-switch">
            <input type="checkbox" checked={ticker.enabled} onChange={event => setTicker({ ...ticker, enabled: event.target.checked })} />
            <span>発車標の最下段に流す</span>
          </label>
        </div>
        <p className="ds-sub">啓発の放送のような文を、発車標のいちばん下に右から左へ流します。チェックを外した文は流しません。</p>
        <ul className="ds-messages">
          {ticker.messages.map((item, index) => (
            <li key={index}>
              <input type="checkbox" checked={item.on} onChange={event => setMessage(index, { on: event.target.checked })} aria-label="この文を流す" />
              <input className="ds-input" value={item.text} onChange={event => setMessage(index, { text: event.target.value })} aria-label={`${index + 1}番目の文`} />
              <button type="button" className="ax-btn sm ghost" onClick={() => moveMessage(index, -1)} disabled={index === 0} aria-label="上へ">↑</button>
              <button type="button" className="ax-btn sm ghost" onClick={() => moveMessage(index, 1)} disabled={index === ticker.messages.length - 1} aria-label="下へ">↓</button>
              <button type="button" className="ax-btn sm ghost" onClick={() => removeMessage(index)}>消す</button>
            </li>
          ))}
        </ul>
        <div className="ds-add">
          <input className="ds-input" value={newText} placeholder="自分で文を書いて追加" onChange={event => setNewText(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { addMessage(newText); setNewText("") } }} />
          <button type="button" className="ax-btn sm" onClick={() => { addMessage(newText); setNewText("") }} disabled={!newText.trim()}>追加</button>
        </div>
        {unusedPresets.length > 0 && (
          <div className="ds-presets">
            <span className="ds-sub">よくある文から追加:</span>
            {unusedPresets.map(text => (
              <button type="button" key={text} className="ds-chip" onClick={() => addMessage(text)}>＋ {text}</button>
            ))}
          </div>
        )}
        <label className="ds-row">
          <span>流れる速さ</span>
          <input type="range" min="30" max="200" step="10" value={ticker.speed} onChange={event => setTicker({ ...ticker, speed: Number(event.target.value) })} />
          <span className="ds-sub">{ticker.speed < 60 ? "ゆっくり" : ticker.speed > 120 ? "速い" : "ふつう"}</span>
        </label>
        {ticker.enabled && preview && (
          <div className="ds-board-preview" aria-label="見本">
            <span className="ds-ticker-track" style={{ animationDuration: `${Math.max(8, (preview.length * 18 + 800) / ticker.speed)}s` }}>{preview}</span>
          </div>
        )}
      </section>
      )}

      {category === "guide" && (<>
      <section className="ax-card ds-section">
        <div className="ds-section-head">
          <h2>ご案内の順番</h2>
          <button type="button" className="ax-btn sm ghost" onClick={() => setGuide({ ...DEFAULT_GUIDE, order: DEFAULT_GUIDE.order.map(item => ({ ...item })) })}>既定に戻す</button>
        </div>
        <p className="ds-sub">「ご案内」欄に出す文の順番です。上から順に続けて流れます。チェックを外したものは出しません。</p>
        <ul className="ds-messages">
          {guide.order.map((item, index) => (
            <li key={item.key} className="ds-guide-row">
              <input type="checkbox" checked={item.on} onChange={event => setGuide(current => ({ ...current, order: current.order.map((entry, i) => (i === index ? { ...entry, on: event.target.checked } : entry)) }))} aria-label="出す" />
              <span>{index + 1}. {GUIDE_PARTS.find(part => part.key === item.key)?.label}</span>
              <button type="button" className="ax-btn sm ghost" onClick={() => moveGuide(index, -1)} disabled={index === 0} aria-label="上へ">↑</button>
              <button type="button" className="ax-btn sm ghost" onClick={() => moveGuide(index, 1)} disabled={index === guide.order.length - 1} aria-label="下へ">↓</button>
            </li>
          ))}
        </ul>
        <label className="ds-check">
          <input type="checkbox" checked={guide.stopsOnlyAlone} onChange={event => setGuide({ ...guide, stopsOnlyAlone: event.target.checked })} />
          <span>停車駅は、待ち合わせ・乗り換えの案内がない列車だけに出す</span>
        </label>
        <label className="ds-row">
          <span>終点での乗り換えは、着いてから</span>
          <select className="ds-input" style={{ width: "auto" }} value={guide.terminalMinutes} onChange={event => setGuide({ ...guide, terminalMinutes: Number(event.target.value) })}>
            {[5, 10, 15, 20, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes}分以内</option>)}
          </select>
          <span>に出る、その駅始発の列車を案内</span>
        </label>
        <label className="ds-row">
          <span>文と文のあいだ</span>
          <select className="ds-input" style={{ width: "auto" }} value={guide.joiner} onChange={event => setGuide({ ...guide, joiner: event.target.value })}>
            <option value="　">全角スペース</option>
            <option value="　　">全角スペース2つ</option>
            <option value="">つなげる</option>
            <option value=" / ">スラッシュ（ / ）</option>
          </select>
        </label>
        <label className="ds-row">
          <span>流れる速さ</span>
          <input type="range" min={GUIDE_SPEED_MIN} max={GUIDE_SPEED_MAX} step="5" value={guide.speed} onChange={event => setGuide({ ...guide, speed: Number(event.target.value) })} />
          <span className="ds-sub">{guide.speed < 40 ? "ゆっくり" : guide.speed > 80 ? "速い" : "ふつう"}</span>
        </label>
        <small className="ds-sub">ご案内の文が欄に入りきらないときに、横に流れる速さです。</small>
        {guidePreview && (
          <div className="ds-board-preview ds-guide-preview" aria-label="見本">
            <span className="ds-guide-track" style={{ animationDuration: `${Math.max(7.5 * 55 / guide.speed, (guidePreview.length * 17 + 600) / guide.speed)}s` }}>{guidePreview}</span>
          </div>
        )}
        {guide.stopsOnlyAlone && guide.order.find(item => item.key === "stops")?.on && <small className="ds-sub">（停車駅は、待ち合わせ・乗り換えのない列車でだけ出ます）</small>}
      </section>

      <section className="ax-card ds-section">
        <div className="ds-section-head">
          <h2>ご案内の文</h2>
          <button type="button" className="ax-btn sm ghost" onClick={() => setTemplates({ ...DEFAULT_TEMPLATES })}>すべて既定に戻す</button>
        </div>
        <p className="ds-sub">発車標の「ご案内」欄の文です。<code>{"{駅}"}</code> のような部分に駅名などが入ります。<code>{"{種別}"}</code> は種別の色で表示されます。</p>
        <div className="ds-templates">
          {TEMPLATE_FIELDS.map(field => {
            const value = templates[field.key] ?? ""
            const changed = value !== DEFAULT_TEMPLATES[field.key]
            return (
              <div className={`ds-template ${changed ? "is-changed" : ""}`} key={field.key}>
                <div className="ds-template-head">
                  <b>{field.label}</b>
                  {field.vars.length > 0 && <span className="ds-sub">使える: {field.vars.map(name => `{${name}}`).join(" ")}</span>}
                  {changed && <button type="button" className="ds-link" onClick={() => setTemplate(field.key, DEFAULT_TEMPLATES[field.key])}>既定に戻す</button>}
                </div>
                <input className="ds-input" value={value} onChange={event => setTemplate(field.key, event.target.value)} placeholder={DEFAULT_TEMPLATES[field.key]} aria-label={field.label} />
                {field.vars.length > 0 && (
                  <div className="ds-board-sample">
                    {fillText(value, field.sample)}
                    {/* 待ち合わせ・乗り換えは結びの文まで続けて見せる */}
                    {field.key === "waitPass" || field.key === "waitStop" ? templates.waitEnd : field.key === "connection" ? templates.connectionEnd : field.key === "terminal" ? templates.terminalEnd : ""}
                  </div>
                )}
                {(field.key === "waitEnd" || field.key === "connectionEnd") && (
                  <div className="ds-board-sample">
                    {fillText(field.key === "waitEnd" ? templates.waitStop : templates.connection, TEMPLATE_FIELDS.find(item => item.key === (field.key === "waitEnd" ? "waitStop" : "connection")).sample)}{value}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
      </>)}

      {category === "flap" && <FlapFrames auto={flapAuto} value={flap} onChange={setFlap} />}

      {category === "places" && <RouteSection data={lineData} stationSettings={stations} value={routes} onChange={setRoutes} />}

      {category === "places" && <StationSection data={lineData} value={stations} onChange={setStations} />}

      <AutoSave field="boardSettings" payload={payload} onSave={onSave} />
    </>
  )
}

function StaffTab({ dataset, onSave }) {
  const [settings, setSettings] = useState(() => staffSettingsOf(dataset))
  const sample = { 列車番号: "1001", 種別: "快速", 行先: "久野山" }
  const tagPreview = kind => {
    const label = settings.labels[kind]
    const usesLabel = settings.body.includes("{札}")
    return {
      label: usesLabel ? "" : label,
      type: settings.showType ? sample.種別 : "",
      body: fillStaffText(settings.body, { ...sample, 札: label }),
    }
  }

  const payload = useMemo(() => ({
    labels: settings.labels,
    body: settings.body,
    showType: settings.showType,
    commonNote: settings.commonNote.trim() || null,
  }), [settings])

  return (
    <>
      <section className="ax-card ds-section">
        <h2>待避・通過待ち・接続の書き方</h2>
        <p className="ds-sub">スタフの記事欄に出る札です。</p>
        <div className="ds-presets">
          <span className="ds-sub">よくある形:</span>
          {STAFF_PRESETS.map(preset => (
            <button type="button" key={preset.id} className="ds-chip" onClick={() => setSettings(current => ({ ...current, ...preset.value, labels: { ...preset.value.labels } }))}>{preset.label}</button>
          ))}
        </div>
        <div className="ds-staff-grid">
          {[["wait", "待避（この列車が待つ）"], ["waitPass", "通過待ち"], ["connection", "接続"]].map(([key, label]) => (
            <label key={key}>
              <span>{label}の札</span>
              <input className="ds-input" value={settings.labels[key]} placeholder={STAFF_DEFAULTS.labels[key]} onChange={event => setSettings({ ...settings, labels: { ...settings.labels, [key]: event.target.value } })} />
            </label>
          ))}
          <label className="ds-wide">
            <span>札のうしろの文（使える: {"{列車番号} {種別} {行先} {札}"}）</span>
            <input className="ds-input" value={settings.body} placeholder={STAFF_DEFAULTS.body} onChange={event => setSettings({ ...settings, body: event.target.value })} />
          </label>
          <label className="ds-check">
            <input type="checkbox" checked={settings.showType} onChange={event => setSettings({ ...settings, showType: event.target.checked })} />
            <span>相手の種別を色付きで出す</span>
          </label>
        </div>
        <div className="ds-staff-preview" aria-label="見本">
          {["wait", "waitPass", "connection"].map(kind => {
            const tag = tagPreview(kind)
            return (
              <span key={kind} className={`ds-tag ${kind !== "connection" ? "is-warn" : ""}`}>
                {tag.label && <b>{tag.label}</b>}
                {tag.type && <span className="ds-tag-type">{tag.type}</span>}
                {tag.body && <span>{tag.body}</span>}
              </span>
            )
          })}
        </div>
      </section>

      <section className="ax-card ds-section">
        <h2>すべての列車に出す特記事項</h2>
        <p className="ds-sub">このダイヤのすべてのスタフの「特記事項」に出します。1行ごとに1項目です。列車ごとの記事・特記事項は、スタフの「編集」から書けます。</p>
        <textarea className="ds-input ds-textarea" rows={4} value={settings.commonNote} placeholder="例: 鷗府〜新鷗府間 工事のため 45km/h 徐行" onChange={event => setSettings({ ...settings, commonNote: event.target.value })} />
      </section>

      <AutoSave field="staffSettings" payload={payload} onSave={onSave} />
    </>
  )
}

// 変えたら少し待って自動で保存する（入力中は待つ）。画面を離れるときに保存し残しがあればすぐ保存
const AUTO_SAVE_DELAY = 700

function AutoSave({ field, payload, onSave }) {
  const [state, setState] = useState("")
  const json = JSON.stringify(payload)
  const lastSaved = useRef(json)
  const pending = useRef(null)
  const latest = useRef({ field, payload, onSave })
  latest.current = { field, payload, onSave }

  const run = useCallback(async () => {
    pending.current = null
    const { field: currentField, payload: currentPayload, onSave: save } = latest.current
    const text = JSON.stringify(currentPayload)
    if (text === lastSaved.current) return
    lastSaved.current = text
    setState("saving")
    try {
      const result = await save(currentField, currentPayload)
      setState(result?.shareFailed ? "shareFailed" : "saved")
    } catch (error) {
      lastSaved.current = null
      setState(`error:${error.message}`)
    }
  }, [])

  useEffect(() => {
    if (json === lastSaved.current) return
    setState("waiting")
    clearTimeout(pending.current)
    pending.current = setTimeout(run, AUTO_SAVE_DELAY)
  }, [json, run])

  useEffect(() => () => {
    if (pending.current) {
      clearTimeout(pending.current)
      run()
    }
  }, [run])

  return (
    <div className="ds-save" role="status">
      {(state === "waiting" || state === "saving") && <span className="ds-sub">保存中…</span>}
      {state === "saved" && <span className="ds-sub">✓ 自動で保存しました</span>}
      {state === "shareFailed" && <span className="ds-sub">✓ 保存しました（共有ページへの反映はできませんでした）</span>}
      {state.startsWith("error:") && <span className="ds-error" role="alert">保存できませんでした：{state.slice(6)}</span>}
      {!state && <span className="ds-sub">変えると自動で保存されます</span>}
    </div>
  )
}

export default function DisplaySettings() {
  const { datasets, selectedDataset, patchDataset } = useDataset()
  const siblings = useMemo(() => datasetSiblings(datasets, selectedDataset), [datasets, selectedDataset])
  // 開いているところは URL に残す（再読み込みしても同じ画面になる）
  const [params, setParams] = useSearchParams()
  const tab = params.get("tab") === "staff" ? "staff" : "board"
  const category = BOARD_CATEGORIES.find(item => item.key === params.get("category"))?.key || BOARD_CATEGORIES[0].key
  const open = next => setParams(next, { replace: true })
  const [all, setAll] = useState(true)
  const [version, setVersion] = useState(0)
  useEffect(() => { setVersion(value => value + 1) }, [selectedDataset?.id])

  if (!selectedDataset) {
    return (
      <div className="ds-page">
        <PageHead crumbs={["データ"]} title="表示の設定" />
        <div className="ax-card ax-empty">ダイヤを選ぶと、そのダイヤの発車標とスタフの文面を変えられます。<Link to="/datasets">ダイヤ管理へ</Link></div>
      </div>
    )
  }

  const targets = all && siblings.length > 1 ? siblings : [selectedDataset]
  const onSave = async (field, value) => {
    const result = await saveDatasetField(targets, field, value)
    patchDataset?.(targets.map(item => item.id), field, value)
    return result
  }

  return (
    <div className="ds-page">
      <PageHead
        crumbs={["データ"]}
        title="表示の設定"
        description="発車標とスタフに出す文を、ダイヤごとに変えられます。共有URLから見る人にも同じ文で表示されます。"
      />
      <div className="ds-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "board"} className={tab === "board" ? "on" : ""} onClick={() => open({ tab: "board", category })}>発車標</button>
        <button type="button" role="tab" aria-selected={tab === "staff"} className={tab === "staff" ? "on" : ""} onClick={() => open({ tab: "staff" })}>スタフ</button>
        {siblings.length > 1 && (
          <label className="ds-check ds-all">
            <input type="checkbox" checked={all} onChange={event => setAll(event.target.checked)} />
            <span>同じファイルのダイヤ（{siblings.map(item => item.diaName || item.name).join("・")}）にもまとめて入れる</span>
          </label>
        )}
      </div>
      {tab === "board" && (
        <div className="ds-categories" role="tablist" aria-label="発車標の設定">
          {BOARD_CATEGORIES.map(item => (
            <button type="button" role="tab" key={item.key} aria-selected={category === item.key} className={category === item.key ? "on" : ""} onClick={() => open({ tab: "board", category: item.key })}>{item.label}</button>
          ))}
        </div>
      )}
      {tab === "board"
        ? <BoardTab key={`board-${version}`} dataset={selectedDataset} onSave={onSave} category={category} />
        : <StaffTab key={`staff-${version}`} dataset={selectedDataset} onSave={onSave} />}
    </div>
  )
}
