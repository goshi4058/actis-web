// β版（テスト用）の偽サーバー。
// Firebase Realtime Database の代わりに、このブラウザの IndexedDB にデータを置く。
// 本物の Firebase には一切つながらない（読み書きともにブラウザの中だけ）。

import { BETA_ACCOUNTS } from "./accounts.js"

const DB_NAME = "actis-beta"
const STORE = "kv"
const KEY = "root"

// Firebase と同じく、配列は「0,1,2… をキーにしたオブジェクト」として持つ
let root = {}
const listeners = new Set()

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function loadRoot() {
  try {
    const db = await openDb()
    return await new Promise(resolve => {
      const request = db.transaction(STORE).objectStore(STORE).get(KEY)
      request.onsuccess = () => resolve(request.result || {})
      request.onerror = () => resolve({})
    })
  } catch (error) {
    console.warn("ACTIS β: 保存領域を開けませんでした（このタブの中だけで動きます）", error)
    return {}
  }
}

export const ready = loadRoot().then(value => {
  root = value && typeof value === "object" ? value : {}
  seedRoles()
  loaded = true
  pending.splice(0).forEach(applyRemote)
})

// ---- 別のタブとの同期 ----
// タブごとに全体の写しを持っているので、書き込みをほかのタブにも送って同じ内容に保つ
// （送らないと、あとから保存したタブが、ほかのタブの書き込みを消してしまう）
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("actis-beta-store")
const pending = []
let loaded = false

function applyRemote(message) {
  if (message.type === "clear") {
    root = {}
    seedRoles()
  } else {
    message.writes.forEach(([parts, value]) => writeAt(parts, value))
  }
  changed()
}

if (channel) {
  channel.onmessage = event => {
    if (loaded) applyRemote(event.data)
    else pending.push(event.data)
  }
}

function commit(writes) {
  writes.forEach(([parts, value]) => writeAt(parts, value))
  channel?.postMessage({ type: "write", writes })
  changed()
}

// β版の管理者・βユーザーの役割（本番の roles/admins・roles/beta と同じ形）
function seedRoles() {
  const admin = BETA_ACCOUNTS.find(account => account.id === "admin")
  const beta = BETA_ACCOUNTS.find(account => account.id === "beta")
  root.roles = root.roles || {}
  root.roles.admins = { ...(root.roles.admins || {}), [admin.uid]: true }
  root.roles.beta = { ...(root.roles.beta || {}), [beta.uid]: true }
}

let saveTimer = null
function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    try {
      const db = await openDb()
      db.transaction(STORE, "readwrite").objectStore(STORE).put(root, KEY)
    } catch (error) {
      console.warn("ACTIS β: 保存に失敗しました", error)
    }
  }, 200)
}

// ---- パスと値の変換 ----

export function splitPath(path) {
  return String(path || "").split("/").filter(Boolean)
}

const SERVER_TIMESTAMP = { ".sv": "timestamp" }
export function serverTimestampValue() {
  return SERVER_TIMESTAMP
}

// 書き込む値を Firebase と同じ形にそろえる（配列→オブジェクト、null・空の除去、時刻の置き換え）
function normalize(value) {
  if (value === undefined || value === null) return null
  if (value && typeof value === "object" && value[".sv"] === "timestamp") return Date.now()
  if (Array.isArray(value)) {
    const result = {}
    value.forEach((item, index) => {
      const normalized = normalize(item)
      if (normalized !== null) result[index] = normalized
    })
    return Object.keys(result).length ? result : null
  }
  if (typeof value === "object") {
    const result = {}
    for (const [key, item] of Object.entries(value)) {
      const normalized = normalize(item)
      if (normalized !== null) result[key] = normalized
    }
    return Object.keys(result).length ? result : null
  }
  if (typeof value === "number" && !Number.isFinite(value)) return null
  return value
}

// 読み出す値を Firebase と同じ形に戻す（数字キーが詰まっていれば配列に）
export function exportValue(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== "object") return value
  const keys = Object.keys(value)
  const allIndex = keys.length > 0 && keys.every(key => /^(0|[1-9]\d*)$/.test(key))
  if (allIndex) {
    const max = Math.max(...keys.map(Number))
    if (max < keys.length * 2) {
      const result = new Array(max + 1).fill(null)
      keys.forEach(key => { result[Number(key)] = exportValue(value[key]) })
      return result
    }
  }
  const result = {}
  keys.forEach(key => { result[key] = exportValue(value[key]) })
  return result
}

export function readRaw(path) {
  // 本物の Firebase が返す、端末とサーバーの時計のずれ（β版は同じ端末なので 0）
  if (path === ".info/serverTimeOffset") return 0
  let node = root
  for (const part of splitPath(path)) {
    if (!node || typeof node !== "object" || !(part in node)) return null
    node = node[part]
  }
  return node ?? null
}

function writeAt(parts, value) {
  if (parts.length === 0) {
    root = value && typeof value === "object" ? value : {}
    return
  }
  const stack = [root]
  let node = root
  for (const part of parts.slice(0, -1)) {
    if (!node[part] || typeof node[part] !== "object") {
      if (value === null) return
      node[part] = {}
    }
    node = node[part]
    stack.push(node)
  }
  const last = parts[parts.length - 1]
  if (value === null) delete node[last]
  else node[last] = value
  // 空になった親を消す（Firebase と同じ）
  for (let i = parts.length - 1; i > 0; i--) {
    const parent = stack[i - 1]
    const key = parts[i - 1]
    if (parent[key] && typeof parent[key] === "object" && Object.keys(parent[key]).length === 0) delete parent[key]
    else break
  }
}

// ---- 読み書き（呼ぶ側は await ready 済みであること） ----

export function setValue(path, value) {
  commit([[splitPath(path), normalize(value)]])
}

export function updateValues(path, values) {
  const base = splitPath(path)
  commit(Object.entries(values || {}).map(([subpath, value]) => [[...base, ...splitPath(subpath)], normalize(value)]))
}

export function clearAll() {
  root = {}
  seedRoles()
  channel?.postMessage({ type: "clear" })
  changed()
}

export function getRoot() {
  return root
}

function changed() {
  scheduleSave()
  listeners.forEach(listener => {
    try { listener() } catch (error) { console.error(error) }
  })
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// ---- push のキー（Firebase 風に時刻順に並ぶ文字列） ----
const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz"
let lastPushTime = 0
let lastRandom = []
export function newPushKey() {
  let now = Date.now()
  const duplicate = now === lastPushTime
  lastPushTime = now
  let head = ""
  for (let i = 0; i < 8; i++) {
    head = PUSH_CHARS.charAt(now % 64) + head
    now = Math.floor(now / 64)
  }
  if (!duplicate) {
    lastRandom = Array.from({ length: 12 }, () => Math.floor(Math.random() * 64))
  } else {
    let i = 11
    while (i >= 0 && lastRandom[i] === 63) { lastRandom[i] = 0; i-- }
    if (i >= 0) lastRandom[i]++
  }
  return head + lastRandom.map(n => PUSH_CHARS.charAt(n)).join("")
}

// 本物の通信らしさを出すための小さな遅れ（遅れがないと見つからない不具合があったため）
export function delay() {
  return new Promise(resolve => setTimeout(resolve, 80 + Math.random() * 170))
}
