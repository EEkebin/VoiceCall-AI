import {
  SlashCommandBuilder,
  ApplicationIntegrationType,
  InteractionContextType,
  MessageFlags,
  ChannelType,
  type ChatInputCommandInteraction,
} from "discord.js";
import { joinAndBridge } from "../audioBridge.js";

export const data = new SlashCommandBuilder()
  .setName("join")
  .setDescription("Join your voice channel and start a live conversation.")
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild);

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Use this in a server.", flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const channel = member?.voice?.channel ?? null;
  if (!channel || channel.type !== ChannelType.GuildVoice) {
    await interaction.editReply("You're not in a voice channel I can join. Hop into one and try again.");
    return;
  }

  try {
    await joinAndBridge(channel);
  } catch (err) {
    console.error("join failed:", err);
    await interaction.editReply("Couldn't start the conversation — is the PersonaPlex server reachable? Try again.");
    return;
  }
  await interaction.editReply(`🎙️ Joined **${channel.name}** — say hi! Use \`/leave\` when you're done.`);
}
