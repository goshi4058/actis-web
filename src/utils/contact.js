// お問い合わせフォームの定義（フォーム・管理センター・データベースのルールで同じ値を使う）
// 保存先: contactMessages/{pushId}（書き込みは誰でも新規作成のみ、読み取りは管理者だけ。database.rules.json）
export const CONTACT_PATH = "contactMessages"

export const CONTACT_CATEGORIES = [
  { value: "bug", label: "不具合の報告" },
  { value: "request", label: "機能の要望" },
  { value: "account", label: "アカウント・データ（削除など）" },
  { value: "privacy", label: "個人情報の取扱い" },
  { value: "other", label: "その他" },
]

export const CONTACT_LIMITS = {
  messageMin: 5,
  messageMax: 4000,
  nameMax: 100,
  emailMax: 254,
}

export function contactCategoryLabel(value) {
  return CONTACT_CATEGORIES.find(item => item.value === value)?.label || value || "不明"
}

export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export const REPLY_MAX = 4000

// replies（{ id: { body, by: "admin" | "user", createdAt } }）を古い順の配列に
export function replyList(item) {
  return Object.entries(item?.replies || {})
    .map(([id, reply]) => ({ id, ...(reply || {}) }))
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
}

export function lastReply(item) {
  const list = replyList(item)
  return list[list.length - 1] || null
}

// 利用者向けの状態: 対応済み／返信あり（最後が運営）／受付済み
export function contactUserState(item) {
  if (item?.status === "done") return { key: "done", label: "対応済み" }
  if (lastReply(item)?.by === "admin") return { key: "replied", label: "返信あり" }
  return { key: "open", label: "受付済み" }
}

export function formatContactDate(value) {
  if (!value) return ""
  return new Date(value).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}
