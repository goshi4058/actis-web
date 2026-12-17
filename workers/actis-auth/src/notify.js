// ACTIS から Discord への通知（ACTIS の bot 名義で、決まったチャンネルに送る）
//
//   POST /report/error     画面で起きたエラー → DISCORD_ERROR_CHANNEL_ID
//   POST /notify/contact   お問い合わせが届いた → DISCORD_CONTACT_CHANNEL_ID
//
// 必要な設定:
//   secret DISCORD_BOT_TOKEN（bot/ の Discord bot と同じトークン。bot にそのチャンネルの「閲覧」「送信」「埋め込みリンク」権限が必要）
//   vars DISCORD_ERROR_CHANNEL_ID・DISCORD_CONTACT_CHANNEL_ID（wrangler.toml）
// トークンが無いときは何も送らず 204 を返す（ACTIS の画面には影響しない）。

const DISCORD_API = "https://discord.com/api/v10"
const DEFAULT_ADMIN_UID = "ACTIS_15e1bbda2e5246729263"
const DEFAULT_DATABASE_URL = "https://oud2-to-staf-default-rtdb.asia-southeast1.firebasedatabase.app"

const CONTACT_CATEGORY = {
  bug: "不具合の報告",
  request: "機能の要望",
  account: "アカウント",
  privacy: "プライバシー",
  other: "その他",
}

function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin") || ""
  if (!origin) return ""
  const list = [String(env.ACTIS_ORIGIN || "").trim(), "https://actis-web.pages.dev"]
  return list.includes(origin) ? origin : ""
}

function reply(request, env, status, body = null) {
  const headers = {
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  }
  const origin = allowedOrigin(request, env)
  if (origin) headers["Access-Control-Allow-Origin"] = origin
  if (body !== null) headers["Content-Type"] = "application/json; charset=UTF-8"
  return new Response(body === null ? null : JSON.stringify(body), { status, headers })
}

export function notifyPreflight(request, env) {
  return reply(request, env, 204)
}

function text(value, max) {
  const result = String(value ?? "").replace(/\u0000/g, "").trim()
  return result.length > max ? `${result.slice(0, max - 1)}…` : result
}

function codeBlock(value, max) {
  return `\`\`\`\n${text(value, max).replace(/```/g, "ˋˋˋ")}\n\`\`\``
}

async function sha1(value) {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 16)
}

// KV で数える（ざっくりの上限。厳密でなくてよい）
async function overLimit(env, key, limit, ttl) {
  if (!env.AUTH_KV) return false
  const count = Number(await env.AUTH_KV.get(key)) || 0
  if (count >= limit) return true
  await env.AUTH_KV.put(key, String(count + 1), { expirationTtl: ttl })
  return false
}

async function postToChannel(env, channelId, payload) {
  const token = String(env.DISCORD_BOT_TOKEN || "").trim()
  if (!token || !channelId) return { skipped: true }
  const response = await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ allowed_mentions: { parse: [] }, ...payload }),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => "")
    console.error("Discord への送信に失敗しました", response.status, detail.slice(0, 300))
    return { ok: false, status: response.status }
  }
  return { ok: true }
}

// ---- 画面のエラー ----

export async function handleErrorReport(request, env) {
  if (!allowedOrigin(request, env)) return reply(request, env, 403, { error: "origin" })
  const raw = await request.text()
  if (raw.length > 12000) return reply(request, env, 413, { error: "too large" })
  let body
  try {
    body = JSON.parse(raw)
  } catch {
    return reply(request, env, 400, { error: "json" })
  }

  const message = text(body.message, 500)
  if (!message) return reply(request, env, 400, { error: "message" })
  const stack = text(body.stack, 1500)
  const page = text(body.url, 300)
  const version = text(body.version, 40)
  const uid = text(body.uid, 64)
  const agent = text(body.userAgent || request.headers.get("User-Agent"), 200)
  const kind = text(body.kind, 40) || "error"

  const ip = request.headers.get("CF-Connecting-IP") || "unknown"
  const hour = Math.floor(Date.now() / 3600000)
  if (await overLimit(env, `err-ip:${ip}:${hour}`, 30, 3700)) return reply(request, env, 429, { error: "rate" })
  if (await overLimit(env, `err-all:${hour}`, 200, 3700)) return reply(request, env, 429, { error: "rate" })

  // 同じエラーは1時間に1回だけ送る
  const fingerprint = await sha1(`${message}\n${stack.split("\n").slice(0, 2).join("\n")}`)
  if (env.AUTH_KV) {
    const seenKey = `err-seen:${fingerprint}`
    if (await env.AUTH_KV.get(seenKey)) return reply(request, env, 202, { ok: true, duplicate: true })
    await env.AUTH_KV.put(seenKey, "1", { expirationTtl: 3600 })
  }

  const fields = [
    { name: "ページ", value: page || "不明", inline: false },
    { name: "バージョン", value: version || "不明", inline: true },
    { name: "ユーザー", value: uid || "ゲスト", inline: true },
    { name: "種類", value: kind, inline: true },
    { name: "ブラウザ", value: agent || "不明", inline: false },
  ]
  if (stack) fields.push({ name: "スタック", value: codeBlock(stack, 1000), inline: false })

  const result = await postToChannel(env, String(env.DISCORD_ERROR_CHANNEL_ID || "").trim(), {
    embeds: [{
      title: "⚠️ ACTIS の画面でエラー",
      description: codeBlock(message, 500),
      color: 0xe8590c,
      fields,
      footer: { text: `id ${fingerprint}` },
      timestamp: new Date().toISOString(),
    }],
  })
  return reply(request, env, result.ok === false ? 502 : 202, { ok: result.ok !== false, skipped: Boolean(result.skipped) })
}

// ---- お問い合わせ ----

// 管理者として Firebase の ID トークンを得る（お問い合わせは管理者しか読めないため）
async function adminIdToken(env, createCustomToken) {
  const apiKey = String(env.FIREBASE_API_KEY || "").trim()
  if (!apiKey) throw new Error("FIREBASE_API_KEY がありません")
  const customToken = await createCustomToken(String(env.ADMIN_UID || DEFAULT_ADMIN_UID), env)
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.idToken) throw new Error("管理者のトークンを作れませんでした")
  return data.idToken
}

export async function handleContactNotify(request, env, createCustomToken) {
  if (!allowedOrigin(request, env)) return reply(request, env, 403, { error: "origin" })
  let body
  try {
    body = await request.json()
  } catch {
    return reply(request, env, 400, { error: "json" })
  }
  const id = String(body?.id || "")
  if (!/^[-_A-Za-z0-9]{10,40}$/.test(id)) return reply(request, env, 400, { error: "id" })
  if (!String(env.DISCORD_BOT_TOKEN || "").trim()) return reply(request, env, 202, { ok: true, skipped: true })

  // 同じお問い合わせは1回だけ
  const notifiedKey = `contact-notified:${id}`
  if (env.AUTH_KV && await env.AUTH_KV.get(notifiedKey)) return reply(request, env, 202, { ok: true, duplicate: true })

  // 本当に届いているお問い合わせかを Firebase で確かめてから送る（でたらめな通知を防ぐ）
  const databaseUrl = String(env.FIREBASE_DATABASE_URL || DEFAULT_DATABASE_URL).replace(/\/$/, "")
  let item
  try {
    const idToken = await adminIdToken(env, createCustomToken)
    const response = await fetch(`${databaseUrl}/contactMessages/${id}.json?auth=${encodeURIComponent(idToken)}`)
    item = response.ok ? await response.json() : null
  } catch (error) {
    console.error("お問い合わせの確認に失敗しました", error)
    return reply(request, env, 502, { error: "lookup" })
  }
  if (!item || typeof item !== "object") return reply(request, env, 404, { error: "not found" })
  if (Number(item.createdAt) < Date.now() - 15 * 60 * 1000) return reply(request, env, 409, { error: "old" })
  if (env.AUTH_KV) await env.AUTH_KV.put(notifiedKey, "1", { expirationTtl: 7 * 24 * 3600 })

  const origin = String(env.ACTIS_ORIGIN || "https://actis-web.com").trim()
  const result = await postToChannel(env, String(env.DISCORD_CONTACT_CHANNEL_ID || "").trim(), {
    embeds: [{
      title: `📮 お問い合わせ：${CONTACT_CATEGORY[item.category] || "その他"}`,
      description: text(item.message, 1800),
      color: 0x1f5fae,
      fields: [
        { name: "名前", value: text(item.name, 100) || "（なし）", inline: true },
        { name: "返信", value: item.uid ? "サインイン中のユーザー（サイト内で返信できます）" : item.email ? "メールアドレスあり" : "返信先なし", inline: true },
        { name: "見る", value: `${origin}/admin`, inline: false },
      ],
      footer: { text: `id ${id}` },
      timestamp: new Date(Number(item.createdAt) || Date.now()).toISOString(),
    }],
  })
  return reply(request, env, result.ok === false ? 502 : 202, { ok: result.ok !== false })
}
