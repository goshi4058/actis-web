export const ADMIN_UID = "ACTIS_15e1bbda2e5246729263"

// β機能（行路組み立て・行路スタフなど、メニューで「β」札が付いたもの）を使えるユーザー。
// 管理者は常に使える。管理センター・実験ページなどの管理機能は含まない。
export const BETA_UIDS = [
  "ACTIS_9c90f475f50247df8b82","ACTIS_4cf0503cf1474fbab6df"
]

export function isAdminUser(user) {
  return Boolean(user?.uid && user.uid === ADMIN_UID)
}

export function isBetaUser(user) {
  return Boolean(user?.uid && (isAdminUser(user) || BETA_UIDS.includes(user.uid)))
}
