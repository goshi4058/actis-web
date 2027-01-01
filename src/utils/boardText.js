// 発車標の文面（ご案内のテンプレートと、最下段に流す案内）
//
// 保存先: users/{uid}/datasets/{datasetId}/boardSettings（共有中のダイヤは sharedDatasets/{shareId}/dataset/boardSettings にも写す）
//   templates: { [キー]: 文 }  変えたものだけ。無いキーは既定の文
//   routes: [{ from, to, name }]  始点〜終点の区間に付けた路線名（boardRoutes.js）
//   flap: { type, dest }  パタパタのコマ（flapFrames.js）
//   stations: { hide, show }  案内に使わない駅（passengerStations.js）
//   ticker: { enabled, speed, messages: [{ text, on }] }

// ご案内のテンプレート。{...} の部分に駅名などが入る
export const TEMPLATE_FIELDS = [
  { key: "allStops", label: "各駅に止まる", vars: [], sample: {} },
  { key: "stopsList", label: "停車駅を並べる", vars: ["停車駅"], sample: { 停車駅: "織本、久野山" } },
  { key: "stopsUntil", label: "〇〇まで各駅", vars: ["駅"], sample: { 駅: "織本" } },
  { key: "stopsUntilAnd", label: "〇〇まで各駅と、その先の停車駅", vars: ["駅", "停車駅"], sample: { 駅: "織本", 停車駅: "鷗府、久野山" } },
  { key: "stopsFrom", label: "〇〇から先は各駅", vars: ["駅"], sample: { 駅: "織本" } },
  { key: "stopsFromAnd", label: "停車駅と、〇〇から先は各駅", vars: ["停車駅", "駅"], sample: { 停車駅: "磯名", 駅: "織本" } },
  { key: "separator", label: "駅名の区切り", vars: [], sample: {} },
  { key: "waitPass", label: "通過待ち（1件分）", vars: ["駅", "種別", "行先"], sample: { 駅: "中町", 種別: "快速", 行先: "久野山" } },
  { key: "waitStop", label: "待ち合わせ（1件分）", vars: ["駅", "種別", "行先"], sample: { 駅: "磯名", 種別: "区快", 行先: "久野山" } },
  { key: "waitEnd", label: "待ち合わせの結び", vars: [], sample: {} },
  { key: "connection", label: "乗り換え（1件分）", vars: ["駅", "路線", "種別", "行先"], sample: { 駅: "織本", 路線: "宮之橋線 ", 種別: "普通", 行先: "宮之橋" } },
  { key: "connectionEnd", label: "乗り換えの結び", vars: [], sample: {} },
  { key: "terminalStart", label: "終点での乗り換え（はじめ）", vars: ["駅"], sample: { 駅: "織本" } },
  { key: "terminal", label: "終点での乗り換え（1件分）", vars: ["路線", "種別", "行先", "時刻"], sample: { 路線: "宮之橋線 ", 種別: "普通", 行先: "宮之橋", 時刻: "06:47" } },
  { key: "terminalEnd", label: "終点での乗り換えの結び", vars: [], sample: {} },
  { key: "delay", label: "運転会: 遅れている列車", vars: ["分"], sample: { 分: "3" } },
  { key: "cancelled", label: "運転会: 運休の列車", vars: [], sample: {} },
  { key: "change", label: "途中で種別が変わる", vars: ["駅", "種別"], sample: { 駅: "織本", 種別: "普通" } },
  { key: "split", label: "途中で列車が分かれる", vars: ["駅", "分割先", "行先", "両数"], sample: { 駅: "織本", 分割先: "宮之橋行き", 行先: "久野山行き", 両数: "2両" } },
  { key: "splitStops", label: "途中で分かれる列車の停車駅（全体）", vars: ["案内"], sample: { 案内: "中町、織本で久野山行きと宮之橋行きを切り離し、久野山行きは久野山、宮之橋行きは宮之橋" } },
  { key: "splitLegs", label: "途中で分かれる列車の停車駅（分かれるところ）", vars: ["停車駅", "分割先", "行先別"], sample: { 停車駅: "中町、織本", 分割先: "久野山行きと宮之橋行き", 行先別: "久野山行きは久野山、宮之橋行きは宮之橋" } },
  { key: "splitLeg", label: "途中で分かれる列車の停車駅（行先1つ分）", vars: ["行先", "停車駅"], sample: { 行先: "宮之橋行き", 停車駅: "宮之橋" } },
  { key: "cut", label: "途中で車両を切り離す", vars: ["駅", "両数"], sample: { 駅: "織本", 両数: "2両" } },
  { key: "join", label: "途中でほかの列車と連結する", vars: ["駅", "始発"], sample: { 駅: "織本", 始発: "宮之橋" } },
  { key: "through", label: "ほかの路線への直通", vars: ["路線"], sample: { 路線: "宮之橋線" } },
  { key: "here", label: "この駅のことを指す言葉", vars: [], sample: {} },
]

export const DEFAULT_TEMPLATES = {
  allStops: "各駅に止まります",
  stopsList: "停車駅は、{停車駅}です",
  stopsUntil: "停車駅は、{駅}までの各駅です",
  stopsUntilAnd: "停車駅は、{駅}までの各駅と、{停車駅}です",
  stopsFrom: "停車駅は、{駅}から先の各駅です",
  stopsFromAnd: "停車駅は、{停車駅}と、{駅}から先の各駅です",
  separator: "、",
  waitPass: "{駅}で{種別} {行先}行きの通過待ち",
  waitStop: "{駅}で{種別} {行先}行きの待ち合わせ",
  waitEnd: "をいたします。",
  connection: "{駅}で{種別} {行先}行き",
  connectionEnd: "にお乗り換えができます。",
  terminalStart: "終点{駅}で",
  terminal: "{路線}{種別} {行先}行き",
  terminalEnd: "にお乗り換えができます。",
  delay: "約{分}分遅れて運転しています。",
  cancelled: "この列車は運休します。",
  change: "{駅}から{種別}に変わります。",
  split: "{駅}で、{分割先}を切り離します。",
  splitStops: "停車駅は、{案内}です",
  splitLegs: "{停車駅}で{分割先}を切り離し、{行先別}",
  splitLeg: "{行先}は{停車駅}",
  cut: "{駅}で{両数}を切り離します。",
  join: "{駅}で{始発}からの列車を連結します。",
  through: "{路線}直通",
  here: "当駅",
}

export const PRESET_MESSAGES = [
  "駆け込み乗車は大変危険です。次の列車をご利用ください。",
  "黄色い点字ブロックの内側でお待ちください。",
  "歩きながらのスマートフォンの操作は、ホームからの転落など思わぬ事故につながり危険です。",
  "優先席付近では、混雑時には携帯電話の電源をお切りください。",
  "不審な物を見つけたときは、お近くの係員までお知らせください。",
  "列車とホームの間が広く空いているところがあります。足元にご注意ください。",
]

export const DEFAULT_TICKER = {
  enabled: false,
  speed: 80,
  messages: PRESET_MESSAGES.slice(0, 3).map(text => ({ text, on: true })),
}

// ご案内に出す文の順番。stops=停車駅、wait=待ち合わせ・通過待ち、connection=乗り換え
export const GUIDE_PARTS = [
  { key: "through", label: "ほかの路線への直通（路線名を付けた区間だけ）", sample: "宮之橋線直通" },
  { key: "change", label: "種別の変更", sample: "織本から普通に変わります。" },
  { key: "coupling", label: "列車の分割・連結", sample: "織本で、宮之橋行きを切り離します。" },
  { key: "wait", label: "待ち合わせ・通過待ち", sample: "中町で快速 久野山行きの通過待ちをいたします。" },
  { key: "connection", label: "乗り換え", sample: "織本で普通 宮之橋行きにお乗り換えができます。" },
  { key: "stops", label: "停車駅", sample: "停車駅は、織本までの各駅と、久野山です" },
  { key: "terminal", label: "終点での乗り換え（その駅始発の列車）", sample: "終点織本で宮之橋線 普通 宮之橋行きにお乗り換えができます。" },
]

export const DEFAULT_GUIDE = {
  order: [{ key: "through", on: true }, { key: "coupling", on: true }, { key: "change", on: true }, { key: "wait", on: true }, { key: "connection", on: true }, { key: "stops", on: true }, { key: "terminal", on: true }],
  // 停車駅は、待ち合わせ・乗り換えの案内がないときだけ出す（これまでの出し方）
  stopsOnlyAlone: true,
  joiner: "　",
  // 欄に入りきらないときに流れる速さ（1秒あたりの画素。これまでは 55 固定）
  speed: 55,
  // 終点での乗り換え: 着いてから何分以内に出る列車を案内するか
  terminalMinutes: 15,
}
export const GUIDE_SPEED_MIN = 20
export const GUIDE_SPEED_MAX = 150

export function guideOf(settings) {
  const saved = settings?.guide && typeof settings.guide === "object" ? settings.guide : {}
  const savedOrder = Array.isArray(saved.order) ? saved.order : Object.values(saved.order || {})
  const order = savedOrder
    .filter(item => item && GUIDE_PARTS.some(part => part.key === item.key))
    .map(item => ({ key: item.key, on: item.on !== false }))
  // 足りないもの（あとで増えた項目など）は後ろに足す。直通と、乗り間違いにかかわる分割・連結は先頭に
const front = ["through", "change", "coupling"]
  const missing = DEFAULT_GUIDE.order.filter(item => !order.some(entry => entry.key === item.key)).map(item => ({ ...item }))
  order.unshift(...missing.filter(item => front.includes(item.key)))
  order.push(...missing.filter(item => !front.includes(item.key)))
  return {
    order,
    stopsOnlyAlone: saved.stopsOnlyAlone !== undefined ? saved.stopsOnlyAlone !== false : DEFAULT_GUIDE.stopsOnlyAlone,
    joiner: typeof saved.joiner === "string" ? saved.joiner : DEFAULT_GUIDE.joiner,
    speed: Math.min(GUIDE_SPEED_MAX, Math.max(GUIDE_SPEED_MIN, Number(saved.speed) || DEFAULT_GUIDE.speed)),
    terminalMinutes: Math.min(60, Math.max(1, Number(saved.terminalMinutes) || DEFAULT_GUIDE.terminalMinutes)),
  }
}

export function templatesOf(settings) {
  const custom = settings?.templates && typeof settings.templates === "object" ? settings.templates : {}
  const result = { ...DEFAULT_TEMPLATES }
  Object.entries(custom).forEach(([key, value]) => {
    if (key in DEFAULT_TEMPLATES && typeof value === "string") result[key] = value
  })
  return result
}

export function tickerOf(settings) {
  const ticker = settings?.ticker && typeof settings.ticker === "object" ? settings.ticker : null
  if (!ticker) return { ...DEFAULT_TICKER, messages: DEFAULT_TICKER.messages.map(item => ({ ...item })) }
  const messages = Array.isArray(ticker.messages)
    ? ticker.messages
    : Object.values(ticker.messages || {})
  return {
    enabled: ticker.enabled === true,
    speed: Math.min(200, Math.max(30, Number(ticker.speed) || DEFAULT_TICKER.speed)),
    messages: messages.filter(item => item && String(item.text || "").trim()).map(item => ({ text: String(item.text), on: item.on !== false })),
  }
}

/** テンプレートを文字列で埋める（{種別} の色付けが要らないところ用） */
export function fillText(template, vars = {}) {
  return String(template || "").replace(/\{([^{}]+)\}/g, (all, name) => (name in vars ? String(vars[name] ?? "") : all))
}

/** テンプレートを部品に分ける: [{ text } | { name }]（画面で {種別} だけ色を付けるため） */
export function templateParts(template) {
  const parts = []
  String(template || "").split(/(\{[^{}]+\})/).forEach(piece => {
    if (!piece) return
    const match = /^\{([^{}]+)\}$/.exec(piece)
    parts.push(match ? { name: match[1] } : { text: piece })
  })
  return parts
}
