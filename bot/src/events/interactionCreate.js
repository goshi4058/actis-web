// スラッシュコマンド・ボタン・セレクトメニューなどを各コマンドに振り分ける。
import { Events, MessageFlags } from 'discord.js';

async function replyError(interaction) {
  const payload = { content: 'エラーが起きました。時間をおいてもう一度お試しください。', flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  } catch {
    // 返信できない（期限切れなど）ときは諦める
  }
}

export default {
  name: Events.InteractionCreate,
  async execute(interaction, client) {
    try {
      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) return;
        await command.execute(interaction);
      } else if (interaction.isAutocomplete()) {
        const command = client.commands.get(interaction.commandName);
        await command?.autocomplete?.(interaction);
      } else if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
        // customId は "コマンド名:引数..." の形
        const [name, ...args] = interaction.customId.split(':');
        const command = client.commands.get(name);
        if (!command?.handleComponent) return;
        await command.handleComponent(interaction, args);
      }
    } catch (err) {
      console.error(`[interaction] ${interaction.commandName ?? interaction.customId}`, err);
      if (interaction.isRepliable()) await replyError(interaction);
    }
  },
};
