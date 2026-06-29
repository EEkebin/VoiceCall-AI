import WebSocket from "ws";
import { config } from "./config.js";

/**
 * A single conversation session with the PersonaPlex (Moshi) server.
 *
 * Protocol (decoded from moshi/server.py):
 *   connect:  GET /api/chat?text_prompt=<persona>&voice_prompt=<voice>
 *   server -> client:  \x00 = ready | \x01 + Opus(24kHz mono) = voice | \x02 + UTF-8 = text
 *   client -> server:  \x01 + Opus(24kHz mono) = mic audio
 */
export class MoshiSession {
  private ws: WebSocket;
  ready = false;

  onReady?: () => void;
  /** A chunk of the model's output Opus (24 kHz) audio stream. */
  onAudio?: (opus: Buffer) => void;
  /** A piece of the model's spoken text. */
  onText?: (text: string) => void;
  onClose?: () => void;

  constructor() {
    const url =
      `${config.MOSHI_WS_URL}/api/chat` +
      `?text_prompt=${encodeURIComponent(config.PERSONA)}` +
      `&voice_prompt=${encodeURIComponent(config.VOICE_PROMPT)}`;
    // rejectUnauthorized:false tolerates the server's self-signed cert if MOSHI_WS_URL is wss://.
    this.ws = new WebSocket(url, { rejectUnauthorized: false });

    this.ws.on("message", (data: WebSocket.RawData, isBinary: boolean) => {
      if (!isBinary) return;
      const buf = data as Buffer;
      if (buf.length === 0) return;
      const kind = buf[0];
      const payload = buf.subarray(1);
      if (kind === 0x00) {
        this.ready = true;
        this.onReady?.();
      } else if (kind === 0x01) {
        this.onAudio?.(payload);
      } else if (kind === 0x02) {
        this.onText?.(payload.toString("utf8"));
      }
    });
    this.ws.on("close", () => this.onClose?.());
    this.ws.on("error", (err) => console.error("moshi ws error:", err));
  }

  /** Send a chunk of mic audio (Opus, 24 kHz mono) to the model. */
  sendAudio(opus: Buffer): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(Buffer.concat([Buffer.from([0x01]), opus]));
    }
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      /* already closing */
    }
  }
}
