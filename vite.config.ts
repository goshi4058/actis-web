import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// バージョンは package.json の "version" だけを書き換えればよい（ヘッダーの表示はここから入る）
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))

const betaFile = (name: string) => fileURLToPath(new URL(`./src/beta/${name}`, import.meta.url))

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // β版（テスト用）: `npm run dev:beta` / `npm run build:beta`、または Cloudflare Pages の beta・beta-* ブランチ（beta-v0.3.2 など）。
  // Firebase をブラウザ内の偽サーバー（src/beta/）に差し替え、本番のサーバーには一切つながない。
  const isBeta = mode === 'beta' || /^beta(-|$)/.test(process.env.CF_PAGES_BRANCH || '')

  return {
    plugins: [react()],
    define: {
      __APP_VERSION__: JSON.stringify(isBeta ? `${pkg.version}-beta` : pkg.version),
      __ACTIS_BETA__: JSON.stringify(isBeta),
    },
    resolve: {
      alias: isBeta
        ? [
            { find: /^firebase\/app$/, replacement: betaFile('firebaseApp.js') },
            { find: /^firebase\/auth$/, replacement: betaFile('firebaseAuth.js') },
            { find: /^firebase\/database$/, replacement: betaFile('firebaseDatabase.js') },
          ]
        : [],
    },
  }
})
