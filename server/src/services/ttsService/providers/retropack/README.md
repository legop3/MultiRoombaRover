# Retro TTS pack

The installer runs the pinned [retro-tts-pack](https://github.com/devinprater/retro-tts-pack)
installer with its checksum-verified asset downloader, then registers one
provider per engine:

| Provider | Engine |
|---|---|
| `sam` | Software Automatic Mouth |
| `sapi4` | Microsoft SAPI 4 voices and their effect modes |
| `truevoice` | Centigram TruVoice |
| `stspeech` | Atari ST Speech |
| `smoothtalker` | SmoothTalker (Dr. Sbaitso) |
| `monologue` | Monolog / ProVoice |
| `prose2000` | Prose 2000 |
| `doubletalkpc` | DoubleTalk PC |
| `bestspeech` | BeSTspeech / Keynote Gold |
| `softvoice` | SoftVoice |
| `echotalk` | Echo II Textalker |
| `mssam` | Microsoft SAPI 5 Sam, Mike, and Mary |
| `onecore` | Microsoft OneCore David, Zira, and Mark |
| `lhtts` | L&H TTS3000 |
| `outspoken` | MacInTalk 1, 2, 3, and Pro (OutSpoken) |
| `tiger`, `leopard`, `lion` | Mac OS X MacInTalk generations (native Panthera host) |

WinTalker needs Wine, and the Amiga Narrator assets are no longer published.

Each playback destination gets one worker that serves every engine. Engines
initialise on first use and stay loaded. All engines render complete WAVs, so
the worker renders sentence by sentence and inserts a short pause between them.

The installer writes `catalog.json` from the pack's voice lists. It keeps only
voices that produced audio, and rate and pitch controls only when changing them
changes the audio. Engine assets are fetched from their original publishers at
build time; their terms are in the installed `licenses` directory.

Prose 2000 and L&H TTS3000 render slower than real time on modest CPUs, so long
messages have gaps between sentences.
