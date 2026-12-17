// /actis — ACTIS Web の案内
//   /actis site    サイトへのリンク
//   /actis latest  最新のアップデートのお知らせ
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { fetchLatestNote } from '../lib/github.js';
import { buildUpdateEmbed, EMBED_COLOR, SITE_URL } from '../lib/updateNote.js';

const siteButton = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('ACTIS Web を開く').setURL(SITE_URL),
  );

export default {
  data: new SlashCommandBuilder()
    .setName('actis')
    .setDescription('ACTIS Web の案内')
    .addSubcommand((s) =>
      s.setName('site').setNameLocalization('ja', 'サイト').setDescription('ACTIS Web へのリンクを表示します'),
    )
    .addSubcommand((s) =>
      s
        .setName('latest')
        .setNameLocalization('ja', '最新情報')
        .setDescription('最新のアップデート内容を表示します'),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'site') {
      await interaction.reply({
        embeds: [
          {
            title: 'ACTIS Web',
            description: 'ダイヤ・運用・発車標・スタフをブラウザで。',
            url: SITE_URL,
            color: EMBED_COLOR,
          },
        ],
        components: [siteButton()],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'latest') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const note = await fetchLatestNote();
      if (!note) {
        await interaction.editReply('お知らせはまだありません。');
        return;
      }
      await interaction.editReply({
        embeds: [buildUpdateEmbed({ version: note.version, fix: note.fix, text: note.text })],
        components: [siteButton()],
      });
    }
  },
};
