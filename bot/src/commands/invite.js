// /invite（ja: 招待リンク）— bot の名前でサーバーの招待リンクを作る。
// 開いた人には「ACTIS から招待されました」と表示される。
// 使えるのは「サーバー管理」権限のある人だけ（サーバー設定 → 連携サービス で変えられる）。
// bot には「招待を作成」権限が必要。
import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';

const DAY = 24 * 60 * 60;

export default {
  data: new SlashCommandBuilder()
    .setName('invite')
    .setNameLocalization('ja', '招待リンク')
    .setDescription('bot の名前でサーバーの招待リンクを作ります')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addChannelOption((o) =>
      o
        .setName('channel')
        .setNameLocalization('ja', 'チャンネル')
        .setDescription('参加した人が最初に開くチャンネル（省略するとこのチャンネル）')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
    )
    .addIntegerOption((o) =>
      o
        .setName('expires')
        .setNameLocalization('ja', '期限')
        .setDescription('有効期限（省略すると無期限）')
        .addChoices(
          { name: '無期限', value: 0 },
          { name: '1時間', value: 60 * 60 },
          { name: '1日', value: DAY },
          { name: '7日', value: 7 * DAY },
        ),
    )
    .addIntegerOption((o) =>
      o
        .setName('uses')
        .setNameLocalization('ja', '回数')
        .setDescription('使える回数（省略すると無制限）')
        .setMinValue(1)
        .setMaxValue(100),
    ),

  async execute(interaction) {
    const channel = interaction.options.getChannel('channel') ?? interaction.channel;
    const maxAge = interaction.options.getInteger('expires') ?? 0;
    const maxUses = interaction.options.getInteger('uses') ?? 0;

    const me = interaction.guild.members.me;
    if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.CreateInstantInvite)) {
      await interaction.reply({
        content: `bot に ${channel} の「招待を作成」権限がありません。サーバー設定 → ロール で bot のロールに付けてください。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // unique: false なら、同じ設定のリンクがあればそれを使い回す（無期限リンクが増え続けない）
    const invite = await channel.createInvite({
      maxAge,
      maxUses,
      unique: false,
      reason: `${interaction.user.tag} が /invite で作成`,
    });

    const limits = [
      maxAge ? `期限: <t:${Math.floor(Date.now() / 1000) + maxAge}:R>` : '期限: なし',
      maxUses ? `回数: ${maxUses}回まで` : '回数: 無制限',
    ].join('　');
    await interaction.reply({
      content: `招待リンクを作りました（${channel}）\n${invite.url}\n${limits}`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
