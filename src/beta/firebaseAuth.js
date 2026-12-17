// β版: "firebase/auth" の代わり。ログインはすべてブラウザの中の偽物。
// 画面上部の β バーから「管理者／β ユーザー／一般ユーザー／ログアウト」を切り替えられる。
// メールアドレスでのログインは、どんなパスワードでも通る（確認メールも送らない）。
import { ADMIN_UID, BETA_UIDS } from "../utils/admin.js"
import { delay } from "./mockStore.js"

const STORAGE_KEY = "actis-beta-user"

export const BETA_ACCOUNTS = [
  { id: "admin", label: "管理者", uid: ADMIN_UID, displayName: "β管理者", email: "admin@beta.actis.test" },
  { id: "beta", label: "βユーザー", uid: BETA_UIDS[0] || "ACTIS_beta_tester", displayName: "βテスター", email: "beta@beta.actis.test" },
  { id: "user", label: "一般ユーザー", uid: "ACTIS_beta_general_user", displayName: "一般ユーザー", email: "user@beta.actis.test" },
]

function makeUser(info) {
  if (!info) return null
  return {
    uid: info.uid,
    email: info.email || null,
    displayName: info.displayName || null,
    emailVerified: true,
    isAnonymous: false,
    photoURL: null,
    providerData: [{ providerId: info.providerId || "beta", uid: info.uid, email: info.email || null }],
    getIdToken: async () => `beta-token.${info.uid}`,
    getIdTokenResult: async () => ({ token: `beta-token.${info.uid}`, claims: {} }),
    reload: async () => {},
    toJSON: () => ({ ...info }),
  }
}

function loadInitialUser() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === "signed-out") return null
    if (saved) return makeUser(JSON.parse(saved))
  } catch {
    // 読めなければ管理者から始める
  }
  return makeUser(BETA_ACCOUNTS[0])
}

const authInstance = {
  currentUser: loadInitialUser(),
  isBetaMock: true,
  listeners: new Set(),
}

function setCurrentUser(info) {
  authInstance.currentUser = makeUser(info)
  try {
    localStorage.setItem(STORAGE_KEY, info ? JSON.stringify(info) : "signed-out")
  } catch {
    // 保存できなくてもこのタブでは動く
  }
  authInstance.listeners.forEach(listener => listener(authInstance.currentUser))
  return authInstance.currentUser
}

export function getAuth() {
  return authInstance
}

export function onAuthStateChanged(auth, callback) {
  const listener = user => callback(user)
  auth.listeners.add(listener)
  // 本物と同じく、登録の直後（非同期）に今の状態を1回知らせる
  Promise.resolve().then(() => {
    if (auth.listeners.has(listener)) callback(auth.currentUser)
  })
  return () => auth.listeners.delete(listener)
}

export async function signOut() {
  await delay()
  setCurrentUser(null)
}

function uidFromEmail(email) {
  let hash = 0
  for (const char of String(email)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return `ACTIS_beta_${hash.toString(16)}`
}

export async function signInWithEmailAndPassword(_auth, email) {
  await delay()
  const user = setCurrentUser({ uid: uidFromEmail(email), email, displayName: String(email).split("@")[0], providerId: "password" })
  return { user }
}

export async function createUserWithEmailAndPassword(auth, email, password) {
  return signInWithEmailAndPassword(auth, email, password)
}

export async function sendEmailVerification() {}
export async function sendPasswordResetEmail() {}

// Discord・Google のログインは β 版では使えない（認証サーバーの戻り先に β の URL がないため）。
// トークンが来た場合は中身の uid だけ読んでログインしたことにする。
export async function signInWithCustomToken(_auth, token) {
  await delay()
  let uid = "ACTIS_beta_token_user"
  try {
    const payload = JSON.parse(atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))
    if (payload.uid) uid = payload.uid
  } catch {
    // 読めなければ仮の uid
  }
  const user = setCurrentUser({ uid, displayName: "トークンのユーザー", providerId: "custom" })
  return { user }
}

// β バーから呼ぶ
export function betaSwitchAccount(accountId) {
  const info = BETA_ACCOUNTS.find(account => account.id === accountId) || null
  return setCurrentUser(info)
}
