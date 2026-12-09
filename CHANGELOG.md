# CHANGELOG // NILVARCUS TELEPROMPTER

All notable changes to Nilvarcus Teleprompter, newest first.
Replaces the earlier per-version `patchnotes-*.md` files.

---

## 🎤 v1.1.0 — THE VOICE SYNC UPDATE

_Consolidates every change since v1.0.1, including the unreleased 1.0.2 and 1.0.3 iterations._

### NEW FEATURES
- **Voice Sync Mode**: The prompter now follows your voice. A local Vosk recogniser (English, offline, on-device) listens to the microphone and advances the cursor only on words that actually match the script. Silence stops the scroll. Wrong words hold the line.
- **Continuous Script Stage**: The old three-line window is gone. The whole script is one scrollable document — spoken words dim to 35%, upcoming words stay full white, and an accent reading highlight marks the word being read (toggleable in Settings).
- **Three Modes**: `Manual → Auto (WPM) → Voice`. Cycle with the mode button or `Space`. Manual arrows still work in every mode as an override.
- **Skipped-Phrase Recovery**: Read ahead of the script and Voice Sync resynchronises: after ~2.5s of unmatched speech, a run of 3+ consecutive matching words within the next 20 tokens jumps the cursor forward.
- **Microphone Selection**: Pick a specific input device in Settings. Switching mid-session restarts capture automatically.
- **Model Manager**: The ~40 MB English speech model downloads on first use, verified by SHA-256, with progress, retry and a status row in Settings. Everything stays local — no cloud, no telemetry.
- **Custom Keybindings**: Every shortcut — Next, Previous, Toggle Mode, Restart and the rest — can be rebound in Settings.
- **Mouse Button Support**: Middle Click, Mouse 4 and Mouse 5 can be bound as triggers, aimed at multi-button peripherals.

### CHANGES & IMPROVEMENTS
- **Standardised Line Parsing**: The prompter respects the original script lines exactly as written. Lines containing punctuation are no longer split into smaller phrases, so full sentences read naturally.
- **Typography**: **Inter (Variable)** is now the stage font, with tuned letter-spacing and line-height for long sessions. Prompter lines keep the script's original casing — no forced ALL-CAPS (CUT banners still render uppercase by design).
- **Progress Readouts**: The top progress bar tracks the word cursor; `SYS // n/m` reports the line position. A mode chip in the status bar always shows `MANUAL / AUTO / VOICE`.
- **Auto (WPM)**: Pacing is word-accurate inside each line, with the countdown chip in the status bar and the bottom pacing guide tracking the current line.
- **CUT Banners**: Headers render as inline banner blocks and get a 1.2s dwell before the next line takes the stage.
- **Phonetic Drops**: `[Word: sound]` hints fade in above the word — now at the moment that word becomes the reading target.
- **Console Off the Script**: The transport, mode button and sliders dock into a console strip at the bottom edge that parks off-screen while reading. Nothing is drawn over the reading column; moving the mouse or pressing a shortcut slides it up.

### REMOVED
- **Voice Auto-Pause** (volume-gate silence detection, including its 5s silence skip) — superseded by Voice Sync.
- **Three-line focus mask** and the **Auto ring indicator** — replaced by the Continuous Script Stage.
- **Rhythmic Line Breaking** — see Standardised Line Parsing above.

### UNDER THE HOOD
- `libvosk` is bound through `koffi` FFI against the vendored `vosk-win64-0.3.45` runtime; audio is captured with an AudioWorklet (ScriptProcessor fallback), resampled to 16 kHz mono Int16 and streamed over IPC.
- New pure module `src/voice-match.js` — tokeniser (numbers and symbols spoken aloud), monotonic cursor matcher, CUT dwell — covered by `npm test` (26 tests).
- Packaging: `npm run package` now fetches the Vosk runtime if missing and produces the NSIS installer plus a portable `.zip` of the unpacked app.

---

## 🎙️ v1.0.1 — THE PROSUMER UPDATE

### NEW FEATURES
- **Acoustic Auto-Pause**: Voice-activated pacing. Stops when you breathe; skips forward after 5s of silence.
- **Flub & Reset**: Hit `Backspace` to flash red and instantly jump back one phrase for a clean retake.
- **Rhythmic Line Breaking**: Intelligent parsing that splits scripts at natural breath points (punctuation).
- **True Blackout Mask**: Smooth CSS focus mask to eliminate off-line distractions.
- **Phonetic Drops**: Inline phonetic support via `[Word: phonetic]`—invisible until you need to read it.
- **Peripheral Pacing Bar**: A minimal 2px guide at the screen edge to track your WPM timing.

### TWEAKS
- **Navigation**: Enhanced `Backspace` logic to reset timers during auto-scroll.
- **Visuals**: Nilvarcus Red visual feedback for "Flub" events.
- **Parsing**: Refined bracket filtering to preserve phonetic tags.

---
© 2026 // NILVARCUS // [ CONTEXT SECURED ]
