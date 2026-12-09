# NILVARCUS // TELEPROMPTER

> **CYBER-INDUSTRIAL SCRIPT OPS // VERSION 1.1.0**

A brutalist, high-performance teleprompter for content creators who demand precision, natural pacing, and a distraction-free environment. Continuous script view, three scroll modes — and a Voice Sync engine that follows what you actually say, entirely offline.

---

## 🕹️ Operations Panel

### 1. Three Scroll Modes
Cycle with the mode button or `Space`:

| Mode | Behaviour |
|---|---|
| **Manual** | Arrows / bound keys step line by line. The view follows. |
| **Auto (WPM)** | The WPM engine paces word by word inside each line, with a numeric countdown and a peripheral pacing guide. |
| **Voice Sync** | A local recogniser listens to your microphone and advances the cursor as you read. Stop talking — the scroll stops. Say the wrong thing — it holds. |

### 2. Voice Sync (offline)
Powered by [Vosk](https://alphacephei.com/vosk/) running on-device through a native FFI binding. No audio ever leaves the machine.

- **Word-accurate**: the cursor advances only on recognised words that match the script (exact match, or one edit for words of five characters or more).
- **Hold, don't race**: silence and mismatched speech stop the cursor instead of drifting ahead.
- **Skip recovery**: if you jump ahead, ~2.5s of unmatched speech plus a run of three consecutive matching words within the next 20 tokens snaps the cursor forward.
- **Manual override always wins**: arrows, Flub and Restart work in every mode.
- **Model**: the English small model (~40 MB) downloads automatically the first time you enter Voice mode and is verified against a SHA-256 checksum. Track the download in **Settings**, retry if it fails.
- **Language**: English scripts only (Vosk `vosk-model-small-en-us-0.15`).

### 3. Continuous Script Stage
One scrolling document replaces the old three-line window.

- Spoken words dim to 35% white; upcoming words stay full white.
- An accent **reading highlight** marks the target word (toggle in Settings).
- The reading point sits at ~38% of the viewport, with a smooth lerp scroll and a gradient fade top and bottom.
- **CUT** headers render as inline banners and get a short dwell before the next line takes over.
- **Phonetic drops**: `[Cholmondeley: Chum-lee]` fades in above the word when that word becomes the target.
- The console strip (transport, mode, sliders) is parked below the bottom edge while you read, so nothing overlaps the script. Moving the mouse or pressing any shortcut slides it up.

### 4. The WPM Engine (Auto mode)
- Dynamic per-line duration from word count, with a 1.5s floor per line.
- **WPM range**: 60 (slow) to 300 (fast). Default 150.
- Adjusting the slider mid-line preserves the relative progress.

### 5. View Customization
- **Font Scaling**: **VIEW // SIZE** slider, 24px to 120px.
- **Fullscreen**: `F`, or the top-right control.
- Progress bar tracks the word cursor; `SYS // n/m` tracks the line position.

---

## 🎙️ Recorder Features

### Flub & Reset Hotkey
Stumbled? Press `Backspace`. The window flashes red and the cursor snaps back one line in every mode.

### Phonetic Drops
Write `[Word: phonetic]` anywhere in the script. The hint stays invisible until that word becomes the reading target.

### Peripheral Pacing Guide
In Auto mode the countdown chip `[ X.Xs ]` sits in the status bar (never over the script) and a 2-pixel progress line anchors to the bottom edge of the screen.

---

## ✂️ Script Formatting (Cyber-Industrial Mode)

The app supports plain text and the **Audio/Visual** format:

```markdown
### INTRODUCTION — [ CUT 01 ]
**VISUAL**
* Camera: Wide shot
* Text: "The Dawn of AI"

**AUDIO**
This is the line I am going to read.
It will be centered and huge.

**VISUAL**
* Cut to: B-Roll
```

### Key Logic
- **`### Headers`**: rendered as **✂ CUT** banners with a pause before the next line.
- **`**AUDIO**` blocks**: only lines inside these blocks are shown.
- **`**VISUAL**` blocks**: camera notes, timestamps and bullet points are filtered out.
- **Plain text**: lines that are only `[brackets]` or `(parentheses)` can be filtered out.

---

## ⌨️ Tactical Controls

| Key | Action |
|---|---|
| **Arrows** | Next / Previous line |
| **Backspace** | "Flub" — jump back one line and flash red |
| **Space** | Cycle mode: Manual → Auto → Voice |
| **F** | Toggle fullscreen |
| **R** | Restart from the top |
| **Esc** | Return to the input screen (stops the microphone) |

Every bind — including mouse buttons 3/4/5 — is rebindable in **Settings**.

---

## 🚀 Build & Run

### Development
```bash
npm install
npm run fetch:vosk     # downloads the win64 Vosk runtime into vendor/ (gitignored)
npm start
npm test               # node --test — voice matcher unit tests
```

### Packaging
```bash
npm run package        # fetches the Vosk runtime if missing, builds the NSIS installer and the portable zip
```

Output lands in `dist/`:
- `nilvarcus-teleprompter Setup 1.1.0.exe` — the installer.
- `nilvarcus-teleprompter-1.1.0-win.zip` — portable build: extract it and run `nilvarcus-teleprompter.exe`, no install needed.
- `dist/win-unpacked/` — the unpacked app before it is zipped.
`libvosk.dll` and its MinGW dependencies ship under `resources/vosk-win64/`; `koffi`'s native module is unpacked outside the asar.

The speech model is **not** bundled — it downloads into `%APPDATA%/nilvarcus-teleprompter/models/` on first use.

---

© 2026 // NILVARCUS // [ MISSION COMPLETE ]