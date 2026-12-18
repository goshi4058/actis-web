// スタフの文面（待避・接続の書き方、特記事項）
//
// 保存先: users/{uid}/datasets/{datasetId}/staffSettings
//   labels: { wait, waitPass, connection }   記事欄の札（既定 待避・通過待・接続）
//   body: "{列車番号}"                         札のうしろに出す文（{列車番号} {種別} {行先}）
//   showType: true                             種別を色付きで出すか
//   commonNote: ""                             すべての列車の特記事項に出す文
// 列車ごとの手入力: users/{uid}/datasets/{datasetId}/staffNotes/{列車のキー} = { note, stations: { 駅のキー: 文 } }

export const STAFF_DEFAULTS = {
  labels: { wait: "待避", waitPass: "通過待", connection: "接続" },
  body: "{列車番号}",
  showType: true,
  commonNote: "",
}

export const STAFF_PRESETS = [
  { id: "default", label: "標準（待避 快速 1001）", value: { labels: { wait: "待避", waitPass: "通過待", connection: "接続" }, body: "{列車番号}", showType: true } },
  { id: "short", label: "短く（待 1001レ）", value: { labels: { wait: "待", waitPass: "通待", connection: "接" }, body: "{列車番号}レ", showType: false } },
  { id: "words", label: "文で（1001レ 快速 久野山行 待避）", value: { labels: { wait: "", waitPass: "", connection: "" }, body: "{列車番号}レ {種別} {行先}行 {札}", showType: false } },
]

export function staffSettingsOf(dataset) {
  const saved = dataset?.staffSettings && typeof dataset.staffSettings === "object" ? dataset.staffSettings : {}
  return {
    labels: { ...STAFF_DEFAULTS.labels, ...(saved.labels || {}) },
    body: typeof saved.body === "string" ? saved.body : STAFF_DEFAULTS.body,
    showType: saved.showType !== false,
    commonNote: typeof saved.commonNote === "string" ? saved.commonNote : "",
  }
}

// Firebase のキーに使えない文字を避ける
export function noteKey(value) {
  return encodeURIComponent(String(value || "")).replace(/\./g, "%2E")
}

export function trainNotesOf(dataset, train) {
  const notes = dataset?.staffNotes && typeof dataset.staffNotes === "object" ? dataset.staffNotes : {}
  const saved = notes[noteKey(train?.id || train?.trainNo || "")] || {}
  return {
    note: typeof saved.note === "string" ? saved.note : "",
    stations: saved.stations && typeof saved.stations === "object" ? saved.stations : {},
  }
}

export function fillStaffText(template, vars) {
  return String(template || "").replace(/\{([^{}]+)\}/g, (all, name) => (name in vars ? String(vars[name] ?? "") : all)).replace(/\s+/g, " ").trim()
}
