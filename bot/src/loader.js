// src/commands/*.js と src/events/*.js を読み込む。
//
// コマンドの形:  export default { data: SlashCommandBuilder, execute(interaction), handleComponent?(interaction, args) }
//   ボタン等の customId は "コマンド名:任意の文字列" にすると、そのコマンドの handleComponent に届く。
// イベントの形:  export default { name: Events.XXX, once?: boolean, execute(...args, client) }
import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

async function loadDir(dir) {
  const full = path.join(here, dir);
  const files = (await readdir(full)).filter((f) => f.endsWith('.js') && !f.startsWith('_')).sort();
  const mods = [];
  for (const f of files) {
    const mod = (await import(pathToFileURL(path.join(full, f)).href)).default;
    if (!mod) throw new Error(`${dir}/${f} に export default がありません`);
    mods.push(mod);
  }
  return mods;
}

export async function loadCommands() {
  const commands = await loadDir('commands');
  for (const c of commands) {
    if (!c.data || typeof c.execute !== 'function') {
      throw new Error(`コマンドの形が正しくありません: ${c.data?.name ?? '(名前なし)'}`);
    }
  }
  return commands;
}

export const loadEvents = () => loadDir('events');
