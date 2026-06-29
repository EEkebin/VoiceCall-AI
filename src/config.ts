import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  DISCORD_TOKEN: z.string().min(1, "DISCORD_TOKEN is required"),
  DISCORD_CLIENT_ID: z.string().min(1, "DISCORD_CLIENT_ID is required"),
  // PersonaPlex (Moshi) WebSocket server. Same box as the bot on the 4090: ws://localhost:8998
  MOSHI_WS_URL: z.string().url().default("ws://localhost:8998"),
  // Persona/system prompt for the model (text_prompt query param). Empty = model default.
  PERSONA: z
    .string()
    .default("You are a friendly, witty member of this Discord voice call. Keep replies short and conversational."),
  // Voice prompt filename from the model's voices dir (voice_prompt query param). Empty = server default.
  VOICE_PROMPT: z.string().default(""),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("❌ Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
