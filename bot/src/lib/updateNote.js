// ACTIS Web のアップデートお知らせの文面を作る。
// 常駐 bot（/actis latest）と GitHub Actions の送信スクリプト（scripts/announce.js）の両方から使う。
// 外部パッケージに依存しないこと（Actions では npm install せずに動かすため）。

export const SITE_URL = 'https://actis-web.com/';
export const EMBED_COLOR = 0x1f6fd1;

// Discord のメッセージフラグ SUPPRESS_NOTIFICATIONS（@silent）
export const SUPPRESS_NOTIFICATIONS = 1 << 12;

const NOTE_PATTERN = /v(\d+(?:\.\d+)+)(?:-fix(\d*))?\.md$/;

/** ".github/update-notes/v0.2.2.1.md" → "0.2.2.1"（v0.2.3-fix2.md → "0.2.3"。形式が違えば ""） */
export function versionFromPath(path) {
  const m = NOTE_PATTERN.exec(path);
  return m ? m[1] : '';
}

/** 同じ番号の小さな修正: v0.2.3.md → 0、v0.2.3-fix.md → 1、v0.2.3-fix2.md → 2 */
export function fixFromPath(path) {
  const m = NOTE_PATTERN.exec(path);
  if (!m || m[2] === undefined) return 0;
  return m[2] ? Number(m[2]) : 1;
}

/** お知らせファイルを送る順（番号 → 修正の回数）に比べる */
export function compareNotePaths(a, b) {
  return compareVersions(versionFromPath(a) || '0', versionFromPath(b) || '0') || fixFromPath(a) - fixFromPath(b);
}

// 1通に付ける画像の数。Discord は同じリンクの embed を4つまで、1つの枠に画像を並べて表示する
export const MAX_IMAGES = 4;

/** お知らせに付ける画像の候補: ".github/update-notes/v0.3.1.md" → [".github/update-notes/v0.3.1-1.png", …] */
export function imagePathsFor(path) {
  if (!NOTE_PATTERN.test(path)) return [];
  const base = path.replace(/\.md$/, '');
  return Array.from({ length: MAX_IMAGES }, (_, i) => `${base}-${i + 1}.png`);
}

/** 添付する画像を、お知らせの枠の下に並べて出す（names は添付ファイルの名前） */
export function withImages(message, names) {
  if (!names.length) return message;
  const [embed, ...rest] = message.embeds;
  return {
    ...message,
    embeds: [
      { ...embed, image: { url: `attachment://${names[0]}` } },
      ...names.slice(1, MAX_IMAGES).map((name) => ({ url: embed.url, image: { url: `attachment://${name}` } })),
      ...rest,
    ],
    attachments: names.slice(0, MAX_IMAGES).map((filename, id) => ({ id, filename })),
  };
}

function fixLabel(fix) {
  if (!fix) return '';
  return fix === 1 ? '（修正）' : `（修正${fix}）`;
}

/** "0.2.10" と "0.2.9" のような番号を数値として比べる（4桁の番号にも対応） */
export function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** 日本時間で start 時〜end 時（翌日にまたがってよい）の間か */
export function isQuietHour(date = new Date(), start = 22, end = 7, timeZone = 'Asia/Tokyo') {
  if (start === end) return false;
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(date),
  );
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** お知らせの embed（Discord API の JSON 形式） */
export function buildUpdateEmbed({ version = '', fix = 0, text, test = false }) {
  const title = test
    ? '🚆 ACTIS Web アップデート（テスト）'
    : version
      ? `🚆 ACTIS Web アップデート v${version}${fixLabel(fix)}`
      : '🚆 ACTIS Web アップデート';
  return {
    title,
    description: text.slice(0, 4096),
    url: SITE_URL,
    color: EMBED_COLOR,
    footer: { text: version && !test ? `ACTIS Web v${version}` : 'ACTIS Web' },
  };
}

export const TEST_TEXT = 'これはACTISのDiscord更新通知のテスト配信です。\n\n実際のサイト更新ではありません。';

/**
 * 送信するメッセージ全体（Discord API の JSON 形式）。
 * mentionRoleId があればロールをメンションする。quiet なら通知音・プッシュ通知なしで送る。
 */
export function buildUpdateMessage({ version, fix = 0, text, test = false, mentionRoleId = '', quiet = false }) {
  const mention = !test && mentionRoleId;
  const message = {
    embeds: [buildUpdateEmbed({ version, fix, text, test })],
    allowed_mentions: { parse: [], roles: mention ? [mentionRoleId] : [] },
  };
  if (mention) message.content = `<@&${mentionRoleId}>`;
  if (quiet) message.flags = SUPPRESS_NOTIFICATIONS;
  return message;
}
