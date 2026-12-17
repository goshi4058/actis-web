// β版: "firebase/app" の代わり。本物の Firebase には接続しない。
export function initializeApp(config = {}) {
  // databaseURL を持たせない → 管理センターは REST ではなく通常の読み込みで一覧を作る
  const { databaseURL: _ignored, ...options } = config
  return { name: "[ACTIS beta]", options, automaticDataCollectionEnabled: false }
}

export function getApp() {
  return initializeApp()
}
