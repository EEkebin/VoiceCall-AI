import { Client, GatewayIntentBits, Events, MessageFlags } from "discord.js";
import { config } from "./config.js";
import { commandMap } from "./commands/index.js";

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

client.once(Events.ClientReady, (c) => {
  console.log(`✅ VoiceCall-AI online as ${c.user.tag} — ${commandMap.size} commands loaded.`);
  console.log(`   PersonaPlex server: ${config.MOSHI_WS_URL}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const command = commandMap.get(interaction.commandName);
  if (!command) return;
  try {
    await command.execute(interaction);
  } catch (err) {
    console.error(`Error in /${interaction.commandName}:`, err);
    const msg = "Something glitched out — try that again.";
    try {
      if (interaction.deferred || interaction.replied) await interaction.editReply(msg);
      else await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
    } catch {
      /* interaction expired */
    }
  }
});

process.on("unhandledRejection", (reason) => console.error("Unhandled promise rejection:", reason));
process.on("uncaughtException", (err) => console.error("Uncaught exception:", err));

await client.login(config.DISCORD_TOKEN);
