// サインインのあとに戻るページ（運転会への参加など）。同じタブのあいだだけ覚える
const KEY = "actis.returnPath"

export function rememberReturnPath(path) {
  try {
    sessionStorage.setItem(KEY, path)
  } catch {
    // 覚えられない環境では、サインイン後はダッシュボードへ
  }
}

export function takeReturnPath(fallback = "/dashboard") {
  try {
    const path = sessionStorage.getItem(KEY) || ""
    sessionStorage.removeItem(KEY)
    // サイトの中の運転会のページだけ
    return /^\/event\/[\w-]+$/.test(path) ? path : fallback
  } catch {
    return fallback
  }
}
