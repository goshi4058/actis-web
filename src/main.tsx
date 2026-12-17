import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// β版だけ: 左下の操作パネル（本番のビルドには入らない）
if (__ACTIS_BETA__) {
  import('./beta/mountBetaBar.jsx')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
