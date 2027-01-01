// GitHub から最新のお知らせファイルを読む。bot の常駐中に使う。
// リポジトリは非公開なので、環境変数 GITHUB_TOKEN（Contents: Read-only）が必要。
import { compareNotePaths, fixFromPath, versionFromPath } from './updateNote.js';

const REPO = process.env.ACTIS_REPO || 'goshi4058/actis-web';
const NOTES_DIR = '.github/update-notes';
const CACHE_MS = 10 * 60 * 1000;

let cache = null; // { at, note }

async function getJson(url) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ACTIS-Bot' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${url}`);
  return res.json();
}

/** main にある一番新しいお知らせ { version, text, path }。なければ null */
export async function fetchLatestNote({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.note;

  const list = await getJson(`https://api.github.com/repos/${REPO}/contents/${NOTES_DIR}?ref=main`);
  const files = list
    .filter((f) => f.type === 'file' && versionFromPath(f.name))
    .sort((a, b) => compareNotePaths(a.name, b.name));
  const latest = files.at(-1);
  let note = null;
  if (latest) {
    const res = await fetch(latest.download_url, { headers: { 'User-Agent': 'ACTIS-Bot' } });
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${latest.download_url}`);
    note = { version: versionFromPath(latest.name), fix: fixFromPath(latest.name), text: (await res.text()).trim(), path: latest.path };
  }
  cache = { at: Date.now(), note };
  return note;
}
