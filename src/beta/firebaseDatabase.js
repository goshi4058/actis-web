// β版: "firebase/database" の代わり（vite.config の alias で差し替わる）。
// アプリが使っている関数だけを、mockStore（ブラウザ内の偽サーバー）の上に作っている。
import {
  delay, exportValue, newPushKey, readRaw, ready, serverTimestampValue,
  setValue, splitPath, subscribe, updateValues,
} from "./mockStore.js"

export function getDatabase(app) {
  return { app, isBetaMock: true }
}

function makeRef(path) {
  const parts = splitPath(path)
  const fullPath = parts.join("/")
  return {
    path: fullPath,
    key: parts.length ? parts[parts.length - 1] : null,
    toString: () => `beta://${fullPath}`,
  }
}

export function ref(_database, path = "") {
  return makeRef(path)
}

export function child(parent, path) {
  return makeRef(`${parent.path}/${path}`)
}

function makeSnapshot(path, rawValue) {
  const value = exportValue(rawValue)
  const parts = splitPath(path)
  return {
    key: parts.length ? parts[parts.length - 1] : null,
    ref: makeRef(path),
    exists: () => value !== null && value !== undefined,
    val: () => (value === undefined ? null : value),
    toJSON: () => value,
    child: sub => makeSnapshot(`${path}/${sub}`, readRaw(`${path}/${sub}`)),
    hasChildren: () => Boolean(value && typeof value === "object" && Object.keys(value).length),
    get size() {
      return value && typeof value === "object" ? Object.keys(value).length : 0
    },
    forEach(callback) {
      if (!rawValue || typeof rawValue !== "object") return false
      for (const key of Object.keys(rawValue)) {
        if (callback(makeSnapshot(`${path}/${key}`, rawValue[key])) === true) return true
      }
      return false
    },
  }
}

// ---- query（orderByChild ＋ equalTo だけ対応） ----

export function orderByChild(path) {
  return { type: "orderByChild", path }
}

export function equalTo(value) {
  return { type: "equalTo", value }
}

export function query(baseRef, ...constraints) {
  return { ...baseRef, constraints }
}

function readQuery(target) {
  const raw = readRaw(target.path)
  const constraints = target.constraints || []
  if (!constraints.length) return raw
  const order = constraints.find(c => c.type === "orderByChild")
  const equal = constraints.find(c => c.type === "equalTo")
  if (!order || !equal || !raw || typeof raw !== "object") return raw
  const result = {}
  for (const [key, item] of Object.entries(raw)) {
    let field = item
    for (const part of splitPath(order.path)) field = field && typeof field === "object" ? field[part] : undefined
    if (field === equal.value) result[key] = item
  }
  return Object.keys(result).length ? result : null
}

// ---- 読み書き ----

export async function get(target) {
  await ready
  await delay()
  // 読み出しは写しを返す（あとで書き換えても偽サーバーの中身は変わらない）
  return makeSnapshot(target.path, structuredClone(readQuery(target)))
}

export async function set(target, value) {
  await ready
  await delay()
  setValue(target.path, value)
}

export async function update(target, values) {
  await ready
  await delay()
  updateValues(target.path, values)
}

export async function remove(target) {
  await ready
  await delay()
  setValue(target.path, null)
}

export function push(parent, value) {
  const reference = makeRef(`${parent.path}/${newPushKey()}`)
  const promise = value === undefined ? Promise.resolve(reference) : set(reference, value).then(() => reference)
  return Object.assign(promise, reference)
}

export function serverTimestamp() {
  return serverTimestampValue()
}

export function onValue(target, callback, cancelCallback) {
  let active = true
  let last
  const emit = () => {
    if (!active) return
    try {
      const raw = readQuery(target)
      const text = JSON.stringify(raw)
      if (text === last) return
      last = text
      callback(makeSnapshot(target.path, structuredClone(raw)))
    } catch (error) {
      if (cancelCallback) cancelCallback(error)
      else console.error(error)
    }
  }
  const unsubscribe = subscribe(emit)
  ready.then(delay).then(emit)
  return () => {
    active = false
    unsubscribe()
  }
}

export function off() {}
