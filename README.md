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
| **Arrows / PgDn** | Next / Previous Line |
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
