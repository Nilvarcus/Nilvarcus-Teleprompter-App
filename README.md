# NILVARCUS // TELEPROMPTER

> **CYBER-INDUSTRIAL SCRIPT OPS // VERSION 1.0.0**

A brutalist, high-performance teleprompter designed for content creators who demand precision, natural pacing, and a distraction-free environment.

---

## 🕹️ Operations Panel

The Nilvarcus Teleprompter is built for speed and adaptability. 

### 1. The WPM Engine (Natural Pacing)
Standard prompters use fixed speeds. This app uses a **Professional WPM (Words Per Minute) Engine**. 
- It reads your text and calculates a dynamic duration for every line. 
- **Longer sentences** stay on screen longer. 
- **Short sentences** advance faster.
- **Minimum Floor**: No line will ever stay for less than 1.5 seconds.
- **WPM Range**: 60 (Slow) to 300 (Fast). Default is 150.

### 2. View Customization
- **Centered Focus**: The reading line is mathematically centered in the viewport, regardless of window size.
- **Font Scaling**: Use the **VIEW // SIZE** slider to scale text from 24px to a massive 120px.
- **Numeric Countdown**: In Auto Mode, a precise `[ X.Xs ]` countdown appears above your text so you know exactly when the switch is coming.

### 3. Anchored Controls
All controls are clustered in the **Bottom-Left Corner**, keeping your main visual path clear for reading.

---

## 🎙️ Prosumer Features (v2.0)

### 1. Acoustic Auto-Pause (Voice Noise Gate)
Enable **Voice Auto-Pause** to let the app listen to your microphone locally.
- **Natural Halts**: The timer automatically pauses when you stop speaking to take a breath or a sip of water.
- **Smart Resumption**: Begins counting down again the exact moment you start speaking.
- **Skip on 5s Silence**: If you let the prompter hang in complete silence for 5 seconds, it will automatically fast-forward to the next line.

### 2. Flub & Reset Hotkey
Stumbled on a line? Press `Backspace` to instantly reset. The window will flash a subtle red, and the text will "snap" backward one phrase, giving you a clean retake. When in auto mode, this completely resets the current timer.

### 3. Rhythmic Line Breaking
The app automatically detects grammatical pauses (`,` `.` `?` `!` `—`) and forces the text to advance in natural, conversational breath-groups instead of awkwardly wrapping mid-sentence.

### 4. True Blackout Focus Mask
A specialized CSS gradient mask heavily dims previous and next lines as they move away from the center. This effectively forces your eyes to focus completely on the current reading phrase without drawing distracting borders.

### 5. Subliminal Phonetic Drops
Tired of stumbling on difficult words? Write `[Cholmondeley: Chum-lee]` inside your script. The phonetic spelling remains invisible until the line hits the exact center focus zone, where it smoothly fades in directly above the word in a minimalist font.

### 6. Peripheral Pacing Guide
In addition to the center numeric countdown, a sleek 2-pixel-thick progress line anchors to the absolute bottom of your screen. Focus exclusively on your delivery while checking your remaining time purely through peripheral vision.

---

## ✂️ Script Formatting (Cyber-Industrial Mode)

While the app supports plain text, it shines with the **Audio/Visual** format:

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

### Key Logic:
- **`### Headers`**: These create **✂ CUT** banners in the prompter. They give you a **2.5-second breath pause** to reset your energy.
- **`**AUDIO**` blocks**: Only lines inside these blocks are shown.
- **`**VISUAL**` blocks**: Timestamps, camera notes, and bullet points are automatically filtered out.

---

## ⌨️ Tactical Controls

| Key | Action |
|---|---|
| **Arrows** | Next / Previous Line |
| **Backspace** | "Flub" — Instantly jump back one phrase and flash Red |
| **Space** | Toggle Auto-Scroll (WPM) |
| **F** | Toggle Fullscreen |
| **R** | Restart Script |
| **Esc** | Return to Mission Control (Input Screen) |

---

## 🚀 Standalone Build

To run the app as a native executable:
1.  Navigate to `dist/NilvarcusTeleprompter-win32-x64/`.
2.  Launch `NilvarcusTeleprompter.exe`.

---

© 2026 // NILVARCUS // [ MISSION COMPLETE ]
