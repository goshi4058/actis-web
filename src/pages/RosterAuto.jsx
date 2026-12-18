// 行路の自動生成: 条件を決めて行路を作り、行路組み立てに下書きとして入れる
import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { get, push, ref, update } from "firebase/database"
import { auth, database } from "../firebase/config"
import PageHead from "../components/shell/PageHead.jsx"
import { useDataset } from "../context/DatasetContext"
import { useDataSource } from "../data/dataSource"
import { DEFAULT_ROSTER_SETTINGS, analyzeRoster, formatDuration, formatTime } from "../utils/rosterCalc"
import { buildSegments, lineOfTrain } from "../utils/branchLines"
import { AUTO_DEFAULTS, applyCrossings, dutyToRoster, generateRosters, isShortDuty, normalizeConditions } from "../roster/autoRoster"
import "./RosterAuto.css"

// 路線を区間（本線・各支線）に分け、区間ごとの駅名にする。いちばん駅の多い区間を本線、ほかを支線と呼ぶ
function lineSections(lines, trains) {
  const sections = []
  lines.forEach(line => {
    const stations = Array.isArray(line.stations) ? line.stations : []
    const own = trains.filter(train => lineOfTrain(train, lines) === line)
    const { ranges } = buildSegments(line, own)
    ranges.forEach(({ lo, hi }) => {
      const names = []
      for (let i = lo; i <= hi; i++) {
        const name = String(stations[i]?.name || "").trim()
        if (name && !names.includes(name)) names.push(name)
      }
      if (names.length) sections.push({ key: `${sections.length}`, names })
    })
  })
  const longest = Math.max(0, ...sections.map(section => section.names.length))
  const mainIndex = sections.findIndex(section => section.names.length === longest)
  sections.forEach((section, index) => {
    section.label = sections.length === 1 ? "全線" : index === mainIndex ? "本線" : `支線（${section.names[0]}〜${section.names[section.names.length - 1]}）`
  })
  // 本線を先頭に
  return mainIndex > 0 ? [sections[mainIndex], ...sections.filter((_, index) => index !== mainIndex)] : sections
}

/**
 * 駅を路線図のように選ぶ。区間（本線・支線）ごとに1行、駅を線でつないで並べる。
 * 分岐駅は本線と支線の両方の行に出る（どちらを押しても同じ駅）
 */
function StationPicker({ sections, stations, value, onChange, emptyLabel }) {
  const selected = new Set(value)
  const rows = sections.length ? sections : [{ key: "all", label: "全線", names: stations }]
  const order = name => stations.indexOf(name)
  const setNames = names => onChange([...new Set(names)].sort((a, b) => order(a) - order(b)))
  const toggle = name => setNames(selected.has(name) ? value.filter(item => item !== name) : [...value, name])
  const toggleRow = names => {
    const all = names.every(name => selected.has(name))
    if (!all) return setNames([...value, ...names])
    // 外すときは、ほかの全部選んである区間と共有する駅（分岐駅）は残す
    const keep = new Set(rows.filter(row => row.names !== names && row.names.every(name => selected.has(name))).flatMap(row => row.names))
    setNames(value.filter(name => !names.includes(name) || keep.has(name)))
  }
  return (
    <div className="ra-picker">
      {rows.map(row => {
        const count = row.names.filter(name => selected.has(name)).length
        const state = count === 0 ? "" : count === row.names.length ? "all" : "some"
        return (
          <div className="ra-line" key={row.key}>
            <button type="button" className={`ra-line-label ${state}`} onClick={() => toggleRow(row.names)} title={state === "all" ? "この区間の駅をまとめて外す" : "この区間の駅をまとめて選ぶ"}>
              <b>{row.label}</b>
              <small>{state === "all" ? "全部選択中" : state === "some" ? `${count}/${row.names.length}駅` : "まとめて選ぶ"}</small>
            </button>
            <div className="ra-stops">
              {row.names.map(name => (
                <button type="button" key={name} className={`ra-stop ${selected.has(name) ? "on" : ""}`} aria-pressed={selected.has(name)} onClick={() => toggle(name)}>
                  <i />
                  <span>{name}</span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
      <div className="ra-picked">
        {value.length ? (
          <>
            <span>選んだ駅（{value.length}）: {value.join("・")}</span>
            <button type="button" className="ra-link" onClick={() => onChange([])}>すべて外す</button>
          </>
        ) : (
          <span className="ra-sub">{emptyLabel || "まだ選んでいません"}</span>
        )}
      </div>
    </div>
  )
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

function NumberField({ label, value, onChange, unit, step = 1, hint }) {
  return (
    <label className="ra-field">
      <span>{label}</span>
      <span className="ra-num">
        <input type="number" min="0" step={step} value={value} onChange={event => onChange(Number(event.target.value))} />
        {unit}
      </span>
      {hint && <small className="ra-sub">{hint}</small>}
    </label>
  )
}

// 行路組み立てと同じチェック（警告・エラーだけ）
function rosterCheck(duty, trainsById, settings) {
  const analysis = analyzeRoster(dutyToRoster(duty, trainsById, 0), trainsById, settings)
  return [...analysis.issues, ...analysis.rows.flatMap(row => row.issues)].filter(issue => issue.level !== "info")
}

function DutyRow({ duty, problems, short }) {
  const [open, setOpen] = useState(false)
  const trains = [...new Set(duty.pieces.flatMap(piece => piece.segments.map(segment => segment.trainId)))]
  return (
    <>
      <tr className="ra-duty" onClick={() => setOpen(!open)}>
        <td><b>{duty.name}</b><small className="ra-sub ra-block">{duty.districtName}</small></td>
        <td className="ax-num ra-nowrap">
          <b>{formatTime(duty.signOn)}</b>{duty.signOnStation !== duty.signOffStation && <span className="ra-sub"> {duty.signOnStation}</span>}
          <span className="ra-arrow">→</span>
          <b>{formatTime(duty.signOff)}</b> <span className="ra-sub">{duty.signOffStation}</span>
        </td>
        <td className="ax-num ra-nowrap">{formatDuration(duty.duty)}</td>
        <td className="ax-num ra-nowrap">{formatDuration(duty.drive)}</td>
        <td className="ax-num ra-nowrap">
          {trains.length}本
          {duty.breaks.length > 0 && <span className="ra-tag">休憩{duty.breaks.length}</span>}
          {(duty.deadheadIn || duty.deadheadOut || duty.links?.some(Boolean)) && <span className="ra-tag ride">便乗</span>}
          {duty.crossed?.length > 0 && <span className="ra-tag cross">区またぎ</span>}
          {short && <span className="ra-tag short">短い</span>}
        </td>
        <td className={`ra-nowrap ${problems.length ? "ra-check-ng" : "ra-check-ok"}`}>{problems.length ? `⚠ ${problems.length}件` : "OK"}</td>
      </tr>
      {open && (
        <tr className="ra-duty-detail">
          <td colSpan={6}>
            {problems.length > 0 && <ul className="ra-problems">{problems.map((issue, index) => <li key={index}>{issue.text}</li>)}</ul>}
            <ol>
              {duty.deadheadIn && <li className="ra-ride"><span className="ra-ride-tag">便乗</span>{duty.deadheadIn.legs.map(ride => <span key={ride.trainId} className="ra-seg"><b>{ride.trainNo}</b> {ride.from} {formatTime(ride.start)} → {ride.to} {formatTime(ride.end)}</span>)}</li>}
              {duty.pieces.map((piece, index) => {
                const breakBefore = duty.breaks.find(item => item.end === piece.start)
                const move = duty.links?.[index]
                return (
                  <li key={piece.id}>
                    {move && (
                      <span className="ra-ride">
                        <span className="ra-ride-tag">便乗</span>
                        {move.legs.map(ride => <span key={ride.trainId} className="ra-seg"><b>{ride.trainNo}</b> {ride.from} {formatTime(ride.start)} → {ride.to} {formatTime(ride.end)}</span>)}
                      </span>
                    )}
                    {breakBefore && <span className="ra-break">休憩 {breakBefore.station} {formatTime(breakBefore.start)}–{formatTime(breakBefore.end)}</span>}
                    {piece.segments.map(segment => (
                      <span key={segment.trainId + segment.from} className="ra-seg">
                        <b>{segment.trainNo}</b> {segment.from} {formatTime(segment.start)} → {segment.to} {formatTime(segment.end)}
                      </span>
                    ))}
                    {duty.crossed?.includes(piece.id) && <span className="ra-tag cross">区またぎ</span>}
                    {index < duty.pieces.length - 1 && !duty.breaks.find(item => item.end === duty.pieces[index + 1].start) && piece.chain === duty.pieces[index + 1].chain && <span className="ra-sub">（そのまま乗り継ぎ）</span>}
                  </li>
                )
              })}
              {duty.deadheadOut && <li className="ra-ride"><span className="ra-ride-tag">便乗</span>{duty.deadheadOut.legs.map(ride => <span key={ride.trainId} className="ra-seg"><b>{ride.trainNo}</b> {ride.from} {formatTime(ride.start)} → {ride.to} {formatTime(ride.end)}</span>)}</li>}
            </ol>
          </td>
        </tr>
      )}
    </>
  )
}

export default function RosterAuto() {
  const navigate = useNavigate()
  const { selectedDatasetId } = useDataset()
  const source = useDataSource()
  const [trains, setTrains] = useState([])
  const [stations, setStations] = useState([])
  const [sections, setSections] = useState([])
  const [folded, setFolded] = useState({})
  const [rosterSettings, setRosterSettings] = useState(DEFAULT_ROSTER_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [conditions, setConditions] = useState(null)
  const [generated, setGenerated] = useState(null)
  const [picked, setPicked] = useState([]) // 使う乗務区またぎの案
  // 選んだ案を当てた結果（案がなければ作ったままの結果）
  const result = useMemo(() => (generated && picked.length ? applyCrossings(generated, picked) : generated), [generated, picked])
  const [replace, setReplace] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")
  const [bulk, setBulk] = useState({ count: 6, station: "", start: "5:30", interval: 60, hours: 9 })

  // 列車・駅と、前に使った条件を読む
  useEffect(() => {
    if (!selectedDatasetId) return undefined
    let cancelled = false
    setLoading(true)
    setGenerated(null)
    ;(async () => {
      const [trainSnap, lineSnap] = await Promise.all([source.read("trains"), source.read("lines")])
      const user = auth.currentUser
      const [saved, settingsSnap] = user
        ? await Promise.all([
          get(ref(database, `users/${user.uid}/datasets/${selectedDatasetId}/rosterAuto`)),
          get(ref(database, `users/${user.uid}/datasets/${selectedDatasetId}/rosterSettings`)),
        ])
        : [null, null]
      if (cancelled) return
      setRosterSettings({ ...DEFAULT_ROSTER_SETTINGS, ...(settingsSnap?.exists() ? settingsSnap.val() : {}) })
      const trainList = Object.entries(trainSnap?.exists() ? trainSnap.val() : {}).map(([id, value]) => ({ ...value, id }))
      const names = []
      const lineList = Object.values(lineSnap?.exists() ? lineSnap.val() : {})
      lineList.forEach(line => {
        (Array.isArray(line.stations) ? line.stations : []).forEach(station => {
          const name = String(station?.name || "").trim()
          if (name && !names.includes(name)) names.push(name)
        })
      })
      setTrains(trainList)
      setStations(names)
      setSections(lineSections(lineList, trainList))
      const base = saved?.exists() ? saved.val() : null
      setConditions(normalizeConditions(base || {
        ...AUTO_DEFAULTS,
        districts: [{ id: newId(), name: "乗務区1", depots: names.slice(0, 1), stations: [], signOnFrom: "", signOnTo: "" }],
      }))
      setLoading(false)
    })().catch(error => {
      if (!cancelled) {
        setMessage(`読み込めませんでした：${error.message}`)
        setLoading(false)
      }
    })
    return () => { cancelled = true }
  }, [selectedDatasetId, source])

  const trainsById = useMemo(() => new Map(trains.map(train => [String(train.id), train])), [trains])
  const set = patch => setConditions(current => ({ ...current, ...patch }))
  const setDistrict = (id, patch) => set({ districts: conditions.districts.map(item => (item.id === id ? { ...item, ...patch } : item)) })
  const setFrame = (index, patch) => set({ frames: conditions.frames.map((item, i) => (i === index ? { ...item, ...patch } : item)) })

  // 行路組み立てのチェックの目安（乗継ぎ・拘束の上限）より緩い条件では作らない
  const checkMinConnection = Number(rosterSettings.minConnection) || 0
  const checkMaxDuty = Number(rosterSettings.maxDutyHours) || 0
  const effective = conditions && {
    ...conditions,
    minConnection: Math.max(Number(conditions.minConnection) || 0, checkMinConnection),
    maxDutyHours: checkMaxDuty > 0 && (!(conditions.maxDutyHours > 0) || conditions.maxDutyHours > checkMaxDuty) ? checkMaxDuty : conditions.maxDutyHours,
  }
  const adjusted = conditions && (effective.minConnection !== conditions.minConnection || effective.maxDutyHours !== conditions.maxDutyHours)
  const checks = useMemo(() => new Map((result?.duties || []).map(duty => [duty, rosterCheck(duty, trainsById, rosterSettings)])), [result, trainsById, rosterSettings])
  const problemCount = [...checks.values()].reduce((sum, list) => sum + list.length, 0)

  const run = () => {
    setMessage("")
    setGenerated(generateRosters(trains, effective))
    setPicked([])
    // 条件はダイヤごとに覚えておく（次に開いたとき用）
    const user = auth.currentUser
    if (user) update(ref(database), { [`users/${user.uid}/datasets/${selectedDatasetId}/rosterAuto`]: conditions }).catch(() => {})
  }

  const addBulkFrames = () => {
    const start = String(bulk.start).match(/^(\d{1,2}):(\d{2})$/)
    if (!start) return
    const base = Number(start[1]) * 60 + Number(start[2])
    const station = bulk.station || conditions.districts[0]?.depots[0] || stations[0] || ""
    const offset = conditions.frames.length
    const fmt = minutes => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
    const frames = Array.from({ length: Math.max(1, Number(bulk.count) || 1) }, (_, index) => {
      const on = base + index * (Number(bulk.interval) || 0)
      return { name: `${offset + index + 1}行路`, district: conditions.districts[0]?.id || "", station, signOn: fmt(on), signOff: fmt(on + Math.round((Number(bulk.hours) || 8) * 60)) }
    })
    set({ frames: [...conditions.frames, ...frames] })
  }

  const save = async () => {
    const user = auth.currentUser
    if (!user || !result?.duties.length) return
    setSaving(true)
    setMessage("")
    try {
      const base = `users/${user.uid}/datasets/${selectedDatasetId}/crewRosters`
      const updates = {}
      if (replace) {
        const current = await get(ref(database, base))
        Object.entries(current.exists() ? current.val() : {}).forEach(([id, roster]) => {
          if (roster?.draft && roster?.generated) updates[`${base}/${id}`] = null
        })
      }
      const now = Date.now()
      result.duties.forEach(duty => {
        const key = push(ref(database, base)).key
        updates[`${base}/${key}`] = dutyToRoster(duty, trainsById, now)
      })
      await update(ref(database), updates)
      setMessage(`${result.duties.length} 行路を下書きとして入れました`)
    } catch (error) {
      setMessage(`保存できませんでした：${error.message}`)
    } finally {
      setSaving(false)
    }
  }

  const head = (
    <PageHead
      crumbs={["乗務", "行路組み立て"]}
      title="行路の自動生成"
      description="条件を決めて行路を自動で作り、行路組み立てに下書きとして入れます。入れたあとは行路組み立てで手直しできます。"
      actions={<Link className="ax-btn" to="/roster">行路組み立てへ</Link>}
    />
  )

  if (!selectedDatasetId) return <div className="ra-page">{head}<div className="ax-card ax-empty">ヘッダーでダイヤを選択してください。</div></div>
  if (loading || !conditions) return <div className="ra-page">{head}<div className="ax-card ax-empty">{message || "読み込み中…"}</div></div>

  const districtOptions = conditions.districts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)

  return (
    <div className="ra-page">
      {head}
      <div className="ra-layout">
        <div className="ra-conditions">
          <section className="ax-card ra-section">
            <h2>作り方</h2>
            <label className="ra-radio">
              <input type="radio" checked={conditions.mode === "cover"} onChange={() => set({ mode: "cover" })} />
              <span><b>全列車を埋める</b><small className="ra-sub">出勤駅から出る列車を早い順に起点にして、できるだけ多くの列車を行路に入れます。行路の数は自動です</small></span>
            </label>
            <label className="ra-radio">
              <input type="radio" checked={conditions.mode === "frames"} onChange={() => set({ mode: "frames" })} />
              <span><b>行路の枠を決めて中身を埋める</b><small className="ra-sub">「〇〇駅 7:00 出勤〜16:00 退勤」のような枠を先に作り、その時間に入る列車を自動で入れます</small></span>
            </label>
            <label className="ra-field">
              <span>行路の名前</span>
              <span className="ra-num"><input value={conditions.namePrefix} onChange={event => set({ namePrefix: event.target.value })} style={{ width: 80 }} />1、{conditions.namePrefix}2…</span>
              {conditions.mode === "frames" && <small className="ra-sub">枠を埋めるときは枠の名前を使います</small>}
            </label>
          </section>

          <section className="ax-card ra-section">
            <div className="ra-head">
              <h2>乗務区</h2>
              <button type="button" className="ax-btn sm" onClick={() => set({ districts: [...conditions.districts, { id: newId(), name: `乗務区${conditions.districts.length + 1}`, depots: [], stations: [], signOnFrom: "", signOnTo: "" }] })}>＋ 乗務区を追加</button>
            </div>
            {conditions.districts.map(district => (
              <div className="ra-district" key={district.id}>
                <div className="ra-head">
                  <input className="ra-name" value={district.name} onChange={event => setDistrict(district.id, { name: event.target.value })} aria-label="乗務区の名前" />
                  <span className="ra-head-tools">
                    <button type="button" className="ax-btn sm ghost" aria-expanded={!folded[district.id]} onClick={() => setFolded({ ...folded, [district.id]: !folded[district.id] })}>{folded[district.id] ? "開く" : "たたむ"}</button>
                    {conditions.districts.length > 1 && <button type="button" className="ax-btn sm ghost" onClick={() => set({ districts: conditions.districts.filter(item => item.id !== district.id) })}>消す</button>}
                  </span>
                </div>
                {folded[district.id] ? (
                  <button type="button" className="ra-folded" onClick={() => setFolded({ ...folded, [district.id]: false })}>
                    <span><small>出勤・退勤</small>{district.depots.join("・") || "未設定"}</span>
                    <span><small>担当</small>{district.limited && district.stations.length ? `${district.stations.join("・")}（${district.stations.length}駅）` : "全線"}</span>
                    {(district.signOnFrom || district.signOnTo) && <span><small>出勤時刻</small>{district.signOnFrom || ""}〜{district.signOnTo || ""}</span>}
                  </button>
                ) : (<>
                <div className="ra-label">出勤・退勤できる駅</div>
                <StationPicker sections={sections} stations={stations} value={district.depots} onChange={value => setDistrict(district.id, { depots: value })} emptyLabel="1つ以上選んでください" />
                <div className="ra-label">担当範囲（乗務できる駅）</div>
                <div className="ra-seg-toggle" role="radiogroup">
                  <label><input type="radio" checked={!district.limited} onChange={() => setDistrict(district.id, { limited: false, stations: [] })} />全線</label>
                  <label><input type="radio" checked={Boolean(district.limited)} onChange={() => setDistrict(district.id, { limited: true })} />選んだ駅だけ</label>
                </div>
                {district.limited && (
                  <StationPicker sections={sections} stations={stations} value={district.stations} onChange={value => setDistrict(district.id, { stations: value })} emptyLabel="駅を選んでください（選ぶまでは全線として扱います）" />
                )}
                {conditions.mode === "cover" && (
                  <div className="ra-row">
                    <label className="ra-field"><span>出勤できる時刻（から）</span><input type="time" value={district.signOnFrom} onChange={event => setDistrict(district.id, { signOnFrom: event.target.value })} /></label>
                    <label className="ra-field"><span>（まで）</span><input type="time" value={district.signOnTo} onChange={event => setDistrict(district.id, { signOnTo: event.target.value })} /></label>
                  </div>
                )}
                </>)}
              </div>
            ))}
          </section>

          <section className="ax-card ra-section">
            <h2>交代と乗継ぎ</h2>
            <div className="ra-label">交代できる駅</div>
            <StationPicker sections={sections} stations={stations} value={conditions.changeStations} onChange={value => set({ changeStations: value })} emptyLabel="選ばないときは、出勤駅と運用の始発・終着の駅" />
            <small className="ra-sub">ここにない駅で折り返すときは、乗務員はそのまま次の列車に乗ります。途中駅を選ぶと、列車の途中でも交代します。</small>
            <div className="ra-row">
              <NumberField label="乗継ぎの最低時間" value={conditions.minConnection} onChange={value => set({ minConnection: value })} unit="分" hint="同じ編成にそのまま乗るときは0分" />
              <NumberField label="出勤から発車まで" value={conditions.prepMinutes} onChange={value => set({ prepMinutes: value })} unit="分" />
              <NumberField label="到着から退勤まで" value={conditions.finishMinutes} onChange={value => set({ finishMinutes: value })} unit="分" />
            </div>
          </section>

          <section className="ax-card ra-section">
            <h2>時間の上限と休憩</h2>
            <div className="ra-row">
              <NumberField label="拘束時間" value={conditions.maxDutyHours} onChange={value => set({ maxDutyHours: value })} unit="時間まで" step={0.5} hint="出勤〜退勤。0 で上限なし" />
              <NumberField label="乗務時間（合計）" value={conditions.maxDriveHours} onChange={value => set({ maxDriveHours: value })} unit="時間まで" step={0.5} />
              <NumberField label="連続乗務" value={conditions.maxContinuousHours} onChange={value => set({ maxContinuousHours: value })} unit="時間まで" step={0.5} hint="これを超える前に休憩を入れる" />
              <NumberField label="休憩" value={conditions.breakMinutes} onChange={value => set({ breakMinutes: value })} unit="分以上" />
            </div>
            <label className="ra-check">
              <input type="checkbox" checked={conditions.balance !== false} onChange={event => set({ balance: event.target.checked })} />
              <span>行路の長さをそろえる（短い行路や、上限いっぱいの行路が偏らないようにする）</span>
            </label>
            {conditions.balance !== false && (
              <div className="ra-row">
                <NumberField label="1行路の乗務時間の目安" value={conditions.targetDriveHours} onChange={value => set({ targetDriveHours: value })} unit="時間" step={0.5} hint="0 なら列車の量から自動" />
                <NumberField label="これより短い行路はなるべく作らない" value={conditions.minDutyHours} onChange={value => set({ minDutyHours: value })} unit="時間" step={0.5} hint="拘束時間。0 なら自動" />
              </div>
            )}
            <label className="ra-check">
              <input type="checkbox" checked={conditions.allowDeadhead !== false} onChange={event => set({ allowDeadhead: event.target.checked })} />
              <span>便乗してよい（出勤駅から乗務する駅まで・乗務を終えた駅から次の列車が出る駅まで・退勤駅まで、ほかの列車に客として乗って移る。乗務時間には数えない）</span>
            </label>
            {conditions.allowDeadhead !== false && (
              <div className="ra-row">
                <NumberField label="1回の便乗" value={conditions.maxDeadheadMinutes} onChange={value => set({ maxDeadheadMinutes: value })} unit="分まで" hint="乗り換え1回まで。0 で上限なし" />
              </div>
            )}
            <div className="ra-label">短い行路（列車1本だけ など）の直し方</div>
            <div className="ra-seg-toggle ra-seg-wrap" role="radiogroup">
              <label><input type="radio" checked={conditions.crossDistrict === "off"} onChange={() => set({ crossDistrict: "off" })} />乗務区はまたがない</label>
              <label><input type="radio" checked={conditions.crossDistrict === "ask"} onChange={() => set({ crossDistrict: "ask" })} />またぐ案を出して確認する</label>
              <label><input type="radio" checked={conditions.crossDistrict === "on"} onChange={() => set({ crossDistrict: "on" })} />確認なしでまたぐ</label>
            </div>
            {conditions.crossDistrict !== "off" && (
              <div className="ra-row">
                <NumberField label="短い行路の目安" value={conditions.shortDriveMinutes} onChange={value => set({ shortDriveMinutes: value })} unit="分より短い乗務" hint="列車1本だけの行路も短い扱い。ほかの乗務区の行路にまとめるか、ほかの乗務区の範囲の乗務を足します" />
              </div>
            )}
            <div className="ra-label">休憩できる駅</div>
            <StationPicker sections={sections} stations={stations} value={conditions.breakStations} onChange={value => set({ breakStations: value })} emptyLabel="選ばないときは、交代できる駅" />
          </section>

          {conditions.mode === "frames" && (
            <section className="ax-card ra-section">
              <h2>行路の枠</h2>
              <table className="ra-frames">
                <thead><tr><th>名前</th><th>乗務区</th><th>出勤・退勤の駅</th><th>出勤</th><th>退勤</th><th /></tr></thead>
                <tbody>
                  {conditions.frames.map((frame, index) => (
                    <tr key={index}>
                      <td><input value={frame.name} onChange={event => setFrame(index, { name: event.target.value })} /></td>
                      <td><select value={frame.district} onChange={event => setFrame(index, { district: event.target.value })}>{districtOptions}</select></td>
                      <td>
                        <select value={frame.station} onChange={event => setFrame(index, { station: event.target.value })}>
                          <option value="">—</option>
                          {stations.map(name => <option key={name}>{name}</option>)}
                        </select>
                      </td>
                      <td><input type="time" value={frame.signOn} onChange={event => setFrame(index, { signOn: event.target.value })} /></td>
                      <td><input type="time" value={frame.signOff} onChange={event => setFrame(index, { signOff: event.target.value })} /></td>
                      <td><button type="button" className="ax-btn sm ghost" onClick={() => set({ frames: conditions.frames.filter((_, i) => i !== index) })}>消す</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="ra-bulk">
                <span>まとめて追加:</span>
                <select value={bulk.station} onChange={event => setBulk({ ...bulk, station: event.target.value })}>
                  <option value="">（出勤駅）</option>
                  {stations.map(name => <option key={name}>{name}</option>)}
                </select>
                <input type="time" value={bulk.start} onChange={event => setBulk({ ...bulk, start: event.target.value })} aria-label="最初の出勤" />
                <span>から</span>
                <input type="number" min="0" value={bulk.interval} onChange={event => setBulk({ ...bulk, interval: event.target.value })} style={{ width: 60 }} aria-label="間隔" />
                <span>分ごとに</span>
                <input type="number" min="1" value={bulk.count} onChange={event => setBulk({ ...bulk, count: event.target.value })} style={{ width: 50 }} aria-label="数" />
                <span>枠、長さ</span>
                <input type="number" min="1" step="0.5" value={bulk.hours} onChange={event => setBulk({ ...bulk, hours: event.target.value })} style={{ width: 50 }} aria-label="長さ" />
                <span>時間</span>
                <button type="button" className="ax-btn sm" onClick={addBulkFrames}>追加</button>
              </div>
            </section>
          )}

          <div className="ra-run ra-run-sticky">
            <button type="button" className="ax-btn primary" onClick={run} disabled={!trains.length}>この条件で作る</button>
            {adjusted && <span className="ra-sub">行路組み立ての設定に合わせて、乗継ぎ {effective.minConnection}分以上{effective.maxDutyHours > 0 ? `・拘束 ${effective.maxDutyHours}時間まで` : ""}で作ります</span>}
            <span className="ra-sub">列車 {trains.length} 本</span>
          </div>
        </div>

        <div className="ra-result">
          {!result ? (
            <div className="ax-card ax-empty">左の条件を決めて「この条件で作る」を押すと、ここに結果が出ます。何度でも作り直せます。</div>
          ) : (
            <>
              <section className="ax-card ra-section">
                <h2>結果</h2>
                <div className="ra-stats">
                  <div><span>行路</span><b>{result.duties.length}</b></div>
                  <div><span>行路に入った列車</span><b>{result.stats.covered} / {result.stats.trains}</b></div>
                  <div><span>一部だけ</span><b>{result.stats.partial}</b></div>
                  <div><span>入らなかった乗務</span><b className={result.uncovered.length ? "warn" : ""}>{result.uncovered.length}</b></div>
                </div>
                {result.duties.length > 0 && (
                  problemCount
                    ? <p className="ra-warn">行路組み立てのチェックで {problemCount} 件の注意があります（行をクリックすると中身が見られます）</p>
                    : <p className="ra-ok">行路組み立てのチェック: すべて OK</p>
                )}
                {result.warnings.map(text => <p key={text} className="ra-warn">{text}</p>)}
                {result.autoChange?.length > 0 && <p className="ra-sub">担当範囲の端の駅（{result.autoChange.join("・")}）でも交代するようにしました。本線と支線をまたぐ列車などは、ここで乗務区が替わります。</p>}
                <label className="ra-check">
                  <input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} />
                  <span>前に自動で作った下書き（まだ確定していないもの）を消して入れ直す</span>
                </label>
                <div className="ra-run">
                  <button type="button" className="ax-btn primary" onClick={save} disabled={saving || !result.duties.length}>{saving ? "入れています…" : "行路組み立てに下書きで入れる"}</button>
                  {message && <span className="ra-sub" role="status">{message}</span>}
                  {message.endsWith("入れました") && <button type="button" className="ax-btn" onClick={() => navigate("/roster")}>行路組み立てを開く →</button>}
                </div>
              </section>

              {generated.proposals?.length > 0 && (
                <section className="ax-card ra-section ra-proposals">
                  <div className="ra-head">
                    <h2>乗務区をまたぐ案 <small className="ra-sub">短い行路を直す案です。使うものにチェック</small></h2>
                    <span className="ra-head-tools">
                      <button type="button" className="ax-btn sm ghost" onClick={() => setPicked(generated.proposals.map(item => item.id))}>すべて使う</button>
                      <button type="button" className="ax-btn sm ghost" onClick={() => setPicked([])}>すべて外す</button>
                    </span>
                  </div>
                  {generated.proposals.map(item => (
                    <label key={item.id} className={`ra-proposal ${picked.includes(item.id) ? "on" : ""}`}>
                      <input type="checkbox" checked={picked.includes(item.id)} onChange={event => setPicked(event.target.checked ? [...picked, item.id] : picked.filter(id => id !== item.id))} />
                      <span>
                        <b>{item.summary}</b>
                        {item.crossed.length > 0 && <small className="ra-sub ra-block">またぐ乗務: {item.crossed.join("、")}</small>}
                      </span>
                    </label>
                  ))}
                </section>
              )}

              {result.duties.length > 0 && (
                <section className="ax-card ra-section">
                  <h2>作った行路 <small className="ra-sub">行をクリックで中身</small></h2>
                  <div className="ra-table-wrap">
                  <table className="ra-duties">
                    <thead><tr><th>名前・乗務区</th><th>出勤 → 退勤</th><th>拘束</th><th>乗務</th><th>本数</th><th>チェック</th></tr></thead>
                    <tbody>{result.duties.map(duty => <DutyRow key={duty.name + duty.signOn} duty={duty} short={isShortDuty(result.c, duty)} problems={checks.get(duty) || []} />)}</tbody>
                  </table>
                  </div>
                </section>
              )}

              {result.uncovered.length > 0 && (
                <section className="ax-card ra-section">
                  <h2>行路に入らなかった乗務</h2>
                  <ul className="ra-uncovered">
                    {result.uncovered.slice(0, 40).map(({ piece, reason }) => (
                      <li key={piece.id}>
                        <b className="ax-num">{piece.segments.map(segment => segment.trainNo).join("→")}</b>{" "}
                        {piece.startStation} {formatTime(piece.start)} → {piece.endStation} {formatTime(piece.end)}
                        <span className="ra-sub">　{reason}</span>
                      </li>
                    ))}
                  </ul>
                  {result.uncovered.length > 40 && <p className="ra-sub">ほか {result.uncovered.length - 40} 件</p>}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
