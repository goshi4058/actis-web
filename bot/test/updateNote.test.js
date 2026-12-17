import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpdateMessage,
  compareVersions,
  isQuietHour,
  SUPPRESS_NOTIFICATIONS,
  versionFromPath,
} from '../src/lib/updateNote.js';

const jst = (h) => new Date(Date.UTC(2026, 11, 1, (h - 9 + 24) % 24, 30));

test('ファイル名から番号を取り出す（4桁も）', () => {
  assert.equal(versionFromPath('.github/update-notes/v0.2.2.1.md'), '0.2.2.1');
  assert.equal(versionFromPath('.github/update-notes/v0.2.10.md'), '0.2.10');
  assert.equal(versionFromPath('.github/update-notes/README.md'), '');
});

test('番号を数値として並べる', () => {
  const list = ['0.2.10', '0.2.2.1', '0.2.9', '0.2.2'].sort(compareVersions);
  assert.deepEqual(list, ['0.2.2', '0.2.2.1', '0.2.9', '0.2.10']);
});

test('日本時間 22:00〜翌7:00 はサイレント', () => {
  assert.equal(isQuietHour(jst(21)), false);
  assert.equal(isQuietHour(jst(22)), true);
  assert.equal(isQuietHour(jst(3)), true);
  assert.equal(isQuietHour(jst(6)), true);
  assert.equal(isQuietHour(jst(7)), false);
  assert.equal(isQuietHour(jst(12)), false);
});

test('お知らせはロールをメンションし、ほかのメンションは無効', () => {
  const m = buildUpdateMessage({ version: '0.2.3', text: '本文 @everyone', mentionRoleId: '123' });
  assert.equal(m.content, '<@&123>');
  assert.deepEqual(m.allowed_mentions, { parse: [], roles: ['123'] });
  assert.equal(m.embeds[0].title, '🚆 ACTIS Web アップデート v0.2.3');
  assert.equal(m.embeds[0].footer.text, 'ACTIS Web v0.2.3');
  assert.equal(m.flags, undefined);
});

test('テスト配信はメンションしない・深夜はサイレント', () => {
  const m = buildUpdateMessage({ text: 'x', test: true, mentionRoleId: '123', quiet: true });
  assert.equal(m.content, undefined);
  assert.deepEqual(m.allowed_mentions.roles, []);
  assert.equal(m.flags, SUPPRESS_NOTIFICATIONS);
});

test('同じ番号の小さな修正（-fix・-fix2）', async () => {
  const { fixFromPath, compareNotePaths } = await import('../src/lib/updateNote.js');
  assert.equal(versionFromPath('.github/update-notes/v0.2.3-fix2.md'), '0.2.3');
  assert.equal(fixFromPath('v0.2.3.md'), 0);
  assert.equal(fixFromPath('v0.2.3-fix.md'), 1);
  assert.equal(fixFromPath('v0.2.3-fix2.md'), 2);
  const list = ['v0.2.3-fix2.md', 'v0.2.4.md', 'v0.2.3.md', 'v0.2.3-fix.md'].sort(compareNotePaths);
  assert.deepEqual(list, ['v0.2.3.md', 'v0.2.3-fix.md', 'v0.2.3-fix2.md', 'v0.2.4.md']);
  const m = buildUpdateMessage({ version: '0.2.3', fix: 2, text: 'x' });
  assert.equal(m.embeds[0].title, '🚆 ACTIS Web アップデート v0.2.3（修正2）');
});
