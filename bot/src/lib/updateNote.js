// ACTIS Web のアップデートお知らせの文面を作る。
// 常駐 bot（/actis latest）と GitHub Actions の送信スクリプト（scripts/announce.js）の両方から使う。
// 外部パッケージに依存しないこと（Actions では npm install せずに動かすため）。

export const SITE_URL = 'https://actis-web.pages.dev/';
export const EMBED_COLOR = 0x1f6fd1;

// Discord のメッセージフラグ SUPPRESS_NOTIFICATIONS（@silent）
export const SUPPRESS_NOTIFICATIONS = 1 << 12;

/** ".github/update-notes/v0.2.2.1.md" → "0.2.2.1"（形式が違えば ""） */
export function versionFromPath(path) {
  const m = /v(\d+(?:\.\d+)+)\.md$/.exec(path);
  return m ? m[1] : '';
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
export function buildUpdateEmbed({ version = '', text, test = false }) {
  const title = test
    ? '🚆 ACTIS Web アップデート（テスト）'
    : version
      ? `🚆 ACTIS Web アップデート v${version}`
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
export function buildUpdateMessage({ version, text, test = false, mentionRoleId = '', quiet = false }) {
  const mention = !test && mentionRoleId;
  const message = {
    embeds: [buildUpdateEmbed({ version, text, test })],
    allowed_mentions: { parse: [], roles: mention ? [mentionRoleId] : [] },
  };
  if (mention) message.content = `<@&${mentionRoleId}>`;
  if (quiet) message.flags = SUPPRESS_NOTIFICATIONS;
  return message;
}
