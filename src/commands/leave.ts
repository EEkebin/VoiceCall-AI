import {
  SlashCommandBuilder,
  ApplicationIntegrationType,
  InteractionContextType,
  MessageFlags,
  type ChatInputCommandInteraction,
} from "discord.js";
import { leaveBridge } from "../audioBridge.js";

export const data = new SlashCommandBuilder()
  .setName("leave")
  .setDescription("Leave the voice channel and end the conversation.")
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild);

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "Use this in a server.", flags: MessageFlags.Ephemeral });
    return;
  }
  const left = leaveBridge(interaction.guild.id);
  await interaction.reply({
    content: left ? "👋 Left the call." : "I'm not in a voice channel here.",
    flags: MessageFlags.Ephemeral,
  });
}
