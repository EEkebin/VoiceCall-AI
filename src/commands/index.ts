import type { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import * as join from "./join.js";
import * as leave from "./leave.js";

export interface Command {
  data: SlashCommandBuilder;
  execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
}

export const commands: Command[] = [join, leave];
export const commandMap = new Map<string, Command>(commands.map((c) => [c.data.name, c]));
