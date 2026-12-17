// ACTIS から管理者への通知（画面のエラー・お問い合わせ）
// 本番では認証 Worker（workers/actis-auth の /report/error・/notify/contact）経由で Discord の決まったチャンネルに送る。
// β版では本番の Discord に送らず、偽サーバーの errorReports / notifications に残す（右下の β パネルで見られる）。
// 手元（localhost）ではコンソールに出すだけ。

import { push, ref } from "firebase/database"
import { auth, database } from "../firebase/config"

const WORKER_URL = "https://auth.actis-web.com"
const MAX_PER_PAGE = 10

const sent = new Set()
let sentCount = 0

function isLocal() {
  return ["localhost", "127.0.0.1"].includes(window.location.hostname)
}

// 送ってよいページの URL（ログインのトークンが入ることがある # 以降と ? 以降は消す）
function pageUrl() {
  return `${window.location.origin}${window.location.pathname}`
}

// ブラウザの拡張機能や、中身のわからないエラーは送らない
function isNoise(message, stack) {
  if (!message) return true
  if (/ResizeObserver loop/i.test(message)) return true
  if (/^Script error\.?$/i.test(message)) return true
  if (/(chrome|moz|safari)-extension:\/\//i.test(stack || "")) return true
  return false
}

async function post(path, body) {
  if (__ACTIS_BETA__) {
    await push(ref(database, path === "/report/error" ? "errorReports" : "notifications"), { path, ...body, at: Date.now() })
    console.info(`[ACTIS β] ${path} に送ったことにしました`, body)
    return
  }
  if (isLocal()) {
    console.info(`[ACTIS] ${path}（手元なので送りません）`, body)
    return
  }
  await fetch(`${WORKER_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  })
}

export function reportError(error, kind = "error") {
  try {
    const message = String(error?.message || error?.reason?.message || error || "").slice(0, 500)
    const stack = String(error?.stack || error?.reason?.stack || "").slice(0, 3000)
    if (isNoise(message, stack)) return
    const key = `${message}\n${stack.split("\n")[1] || ""}`
    if (sent.has(key) || sentCount >= MAX_PER_PAGE) return
    sent.add(key)
    sentCount++
    post("/report/error", {
      kind,
      message,
      stack,
      url: pageUrl(),
      version: __APP_VERSION__,
      uid: auth.currentUser?.uid || "",
      userAgent: navigator.userAgent,
    }).catch(() => {})
  } catch {
    // 通知の失敗で画面を止めない
  }
}

let installed = false
export function installErrorReporter() {
  if (installed) return
  installed = true
  window.addEventListener("error", event => reportError(event.error || event.message, "error"))
  window.addEventListener("unhandledrejection", event => reportError(event.reason, "promise"))
}

// お問い合わせが保存できたあとに呼ぶ（届いたことを Discord に知らせる）
export function notifyContact(id) {
  if (!id) return
  post("/notify/contact", { id }).catch(() => {})
}
