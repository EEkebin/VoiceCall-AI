import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";
import prism from "prism-media";
import {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  StreamType,
  entersState,
  EndBehaviorType,
  VoiceConnectionStatus,
  type VoiceConnection,
  type AudioPlayer,
} from "@discordjs/voice";
import type { VoiceBasedChannel } from "discord.js";
import { MoshiSession } from "./moshi.js";

const ffmpegPath = (ffmpegStatic as unknown as string | null) ?? "ffmpeg";
if (ffmpegPath) process.env.FFMPEG_PATH = ffmpegPath;

// Discord voice receive/playback PCM = 48 kHz, 16-bit, stereo. One 20 ms frame:
const FRAME_BYTES = 48000 * 0.02 * 2 * 2; // 3840 bytes (960 samples * 2ch * 2 bytes)
const FRAME_SAMPLES = FRAME_BYTES / 2; // 1920 int16 values
const FRAME_MS = 20;

function clampI16(v: number): number {
  return v < -32768 ? -32768 : v > 32767 ? 32767 : v;
}

/** One active voice session in a guild: Discord audio <-> PersonaPlex (Moshi). */
export class GuildBridge {
  readonly channelId: string;
  private connection: VoiceConnection;
  private player: AudioPlayer;
  private moshi!: MoshiSession;
  private micEncoder!: ChildProcessWithoutNullStreams; // mixed 48k stereo PCM -> Opus 24k
  private speakerDecoder!: ChildProcessWithoutNullStreams; // Moshi Opus 24k -> 48k stereo PCM
  // Per-speaking-user decoded PCM (48 kHz stereo), consumed by the mixer.
  private userPcm = new Map<string, Buffer>();
  private subscribed = new Set<string>();
  private mixTimer?: NodeJS.Timeout;
  private stopped = false;

  constructor(channel: VoiceBasedChannel) {
    this.channelId = channel.id;
    this.connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false, // must hear users to bridge their audio
      selfMute: false,
    });
    this.connection.on("error", (e) => console.warn("voice connection error:", e));
    this.player = createAudioPlayer();
    this.connection.subscribe(this.player);
  }

  async start(): Promise<void> {
    await entersState(this.connection, VoiceConnectionStatus.Ready, 20_000);

    // --- Moshi session ---
    this.moshi = new MoshiSession();
    this.moshi.onText = (t) => process.stdout.write(t); // model's words (debug/visibility)
    this.moshi.onClose = () => this.stop();

    // --- Playback path: Moshi Opus(24k) -> ffmpeg -> 48k stereo PCM -> Discord ---
    this.speakerDecoder = spawn(ffmpegPath, [
      "-hide_banner", "-loglevel", "error",
      "-f", "ogg", "-i", "pipe:0",
      "-f", "s16le", "-ar", "48000", "-ac", "2", "pipe:1",
    ]);
    this.speakerDecoder.stderr.on("data", () => {});
    this.moshi.onAudio = (opus) => {
      if (!this.speakerDecoder.killed) this.speakerDecoder.stdin.write(opus);
    };
    const resource = createAudioResource(this.speakerDecoder.stdout, { inputType: StreamType.Raw });
    this.player.play(resource);

    // --- Mic path: Discord users -> mixer -> ffmpeg -> Opus(24k) -> Moshi ---
    this.micEncoder = spawn(ffmpegPath, [
      "-hide_banner", "-loglevel", "error",
      "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", "pipe:0",
      "-ar", "24000", "-ac", "1", "-c:a", "libopus", "-f", "ogg", "pipe:1",
    ]);
    this.micEncoder.stderr.on("data", () => {});
    this.micEncoder.stdout.on("data", (chunk: Buffer) => this.moshi.sendAudio(chunk));

    // Subscribe to each user as they start speaking; decode their Opus to 48k stereo PCM.
    const receiver = this.connection.receiver;
    receiver.speaking.on("start", (userId) => this.subscribeUser(userId));

    // Mixer: every 20 ms, sum one frame from each user (silence if none) and feed the encoder.
    this.mixTimer = setInterval(() => this.mixFrame(), FRAME_MS);
  }

  private subscribeUser(userId: string): void {
    if (this.subscribed.has(userId)) return;
    this.subscribed.add(userId);
    const opusStream = this.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 1000 },
    });
    const decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    if (!this.userPcm.has(userId)) this.userPcm.set(userId, Buffer.alloc(0));
    decoder.on("data", (pcm: Buffer) => {
      this.userPcm.set(userId, Buffer.concat([this.userPcm.get(userId) ?? Buffer.alloc(0), pcm]));
    });
    const cleanup = (): void => {
      this.subscribed.delete(userId);
      decoder.destroy();
    };
    opusStream.on("end", cleanup);
    opusStream.on("error", cleanup);
    opusStream.pipe(decoder);
  }

  private mixFrame(): void {
    if (this.stopped || this.micEncoder.killed) return;
    const mix = new Int16Array(FRAME_SAMPLES); // zero-filled = silence
    for (const [userId, buf] of this.userPcm) {
      if (buf.length < FRAME_BYTES) continue;
      for (let i = 0; i < FRAME_SAMPLES; i++) {
        mix[i] = clampI16(mix[i]! + buf.readInt16LE(i * 2));
      }
      this.userPcm.set(userId, buf.subarray(FRAME_BYTES));
    }
    const out = Buffer.alloc(FRAME_BYTES);
    for (let i = 0; i < FRAME_SAMPLES; i++) out.writeInt16LE(mix[i]!, i * 2);
    this.micEncoder.stdin.write(out);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.mixTimer) clearInterval(this.mixTimer);
    this.moshi?.close();
    for (const p of [this.micEncoder, this.speakerDecoder]) {
      try {
        p?.kill("SIGKILL");
      } catch {
        /* already dead */
      }
    }
    try {
      this.connection.destroy();
    } catch {
      /* already destroyed */
    }
  }
}

// One bridge per guild.
const bridges = new Map<string, GuildBridge>();

export async function joinAndBridge(channel: VoiceBasedChannel): Promise<void> {
  const existing = bridges.get(channel.guild.id);
  if (existing) existing.stop();
  const bridge = new GuildBridge(channel);
  bridges.set(channel.guild.id, bridge);
  try {
    await bridge.start();
  } catch (err) {
    bridge.stop();
    bridges.delete(channel.guild.id);
    throw err;
  }
}

export function leaveBridge(guildId: string): boolean {
  const bridge = bridges.get(guildId);
  if (!bridge) return false;
  bridge.stop();
  bridges.delete(guildId);
  return true;
}
