# VoiceCall-AI 🎙️

> A Discord bot that **joins a voice call and holds a real, full-duplex conversation** — powered by NVIDIA **PersonaPlex** (Moshi).

`/join` and the bot drops into your voice channel and talks with you naturally — it listens and speaks at
the same time, handles interruptions and backchannels. `/leave` and it's gone. Two commands, that's it.

## How it works

```
Discord voice call  (Opus 48 kHz)
        │  receive (all speakers mixed)        ▲  play model voice
        ▼                                       │
   VoiceCall-AI bot (Node) ── ffmpeg 48k⇄24k ── WebSocket /api/chat ──┐
                                                                 ▼
                              PersonaPlex (Moshi) server  ── GPU (bf16) ──> speech-to-speech
```

The bot is a **GPU-free audio bridge**. It mixes everyone in the call into one stream, transcodes to the
24 kHz Opus the Moshi server expects, streams it over the WebSocket, and plays the model's returned voice
back into the channel. The model itself (`nvidia/personaplex-7b-v1`) is full-duplex — it *is* the
conversation (no separate speech-to-text or LLM step).

## ⚠️ Hardware requirement

PersonaPlex is a **7B Moshi model** and needs an **Ampere/Hopper/Ada GPU with bf16** and **~16–24 GB VRAM**.

- ✅ **RTX 4090 (24 GB)** / A100 / H100 — works.
- ❌ **Tesla P100 (16 GB, Pascal)** — *empirically confirmed to fail*: the weights alone take 15.2 GB
  (OOM before inference) and Pascal lacks bf16. Don't bother.

Run the **server on the GPU box**; the bot can run on the same box (`MOSHI_WS_URL=ws://localhost:8998`)
or anywhere that can reach it on the LAN.

## Setup

### 1. Discord application
A bot application with **`bot`** + **`applications.commands`** scopes, invited to your server with
**Connect** + **Speak** voice permissions. (No privileged message intents needed — it only uses voice.)

### 2. PersonaPlex server (the GPU box)
Accept the gated license at https://huggingface.co/nvidia/personaplex-7b-v1, then:

```bash
cp .env.example .env     # set HF_TOKEN
podman-compose up -d --build personaplex   # downloads ~14 GB weights, serves ws on :8998
curl -k https://localhost:8998   # the model also has its own web UI to sanity-check
```

### 3. The bot
```bash
cp .env.example .env     # set DISCORD_TOKEN, DISCORD_CLIENT_ID, MOSHI_WS_URL
npm install
npm run deploy           # register /join + /leave (replaces any old commands)
npm run dev              # run the bot
```

In Discord: join a voice channel, run **`/join`**, and talk. **`/leave`** to end.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` / `DISCORD_CLIENT_ID` | — | Bot credentials. |
| `MOSHI_WS_URL` | `ws://localhost:8998` | PersonaPlex server (`ws://<4090-ip>:8998` over LAN). |
| `PERSONA` | a friendly call member | `text_prompt` — the model's role/personality. |
| `VOICE_PROMPT` | (server default) | `voice_prompt` filename to pick the model's voice. |
| `HF_TOKEN` | — | Hugging Face token (gated model), used by the **server**. |

## Status / notes

- The **server side runs** (verified building + loading the model); it just needs a 24 GB-class GPU.
- The **audio bridge** (mixing + Opus 48k⇄24k transcode + Moshi WS framing) is implemented to the
  decoded protocol but **needs real validation on the GPU box** — latency/echo/turn-taking may need
  tuning (ffmpeg buffering, playback gaps during silence).
- Multiple speakers are **mixed** into the single conversational stream.

## Disclaimer

Personal, self-hosted project — use responsibly. PersonaPlex is under the NVIDIA Open Model License +
CC-BY-4.0; review NVIDIA's terms and use-case restrictions. Be transparent with people in the call that
they're talking to an AI, and follow Discord's Terms of Service. No warranty.
