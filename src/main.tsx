import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installErrorReporter, reportError } from './utils/notify.js'

// β版だけ: 右下の操作パネル（本番のビルドには入らない）
if (__ACTIS_BETA__) {
  import('./beta/mountBetaBar.jsx')
}

// 画面のエラーを管理者に知らせる（本番は Discord、β版は偽サーバー）
installErrorReporter()

createRoot(document.getElementById('root')!, {
  onUncaughtError: (error, info) => {
    console.error(error, info?.componentStack)
    reportError(error, 'react')
  },
  onCaughtError: (error, info) => {
    console.error(error, info?.componentStack)
    reportError(error, 'react')
  },
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
