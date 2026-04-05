# GEMINI.md // NILVARCUS TELEPROMPTER

## Project Overview
Nilvarcus Teleprompter is a high-performance, brutalist-style desktop application built with Electron. It is designed for content creators, featuring a dynamic **WPM (Words Per Minute) Engine** that calculates natural reading pacing line-by-line.

### Core Technologies
- **Runtime:** Electron (^35.0.0)
- **Frontend:** Vanilla JavaScript (ES6+), HTML5, CSS3
- **Styling:** Custom "Cyber-Industrial" CSS with Inter and DM Mono fonts
- **Build System:** `electron-builder` for portable Windows executables

## Architecture & Logic
The application follows a standard Electron structure with a clear separation between the main process and the renderer.

### Main Process (`main.js`)
- Manages the application lifecycle and window creation.
- Configures security settings (context isolation, disabled node integration in renderer).
- Handles external link opening via the system browser.

### Renderer Process (`app.js`)
- **Script Parsing:** Supports two modes:
    - **Section Mode:** Filters content within `**AUDIO**` and `**VISUAL**` blocks. Headers (`###`) are treated as "CUT" points with pauses.
    - **Plain Mode:** Filters bracketed text `[like this]` and parentheses `(like this)`.
- **WPM Engine:** Calculates line duration based on word count with a minimum floor of 1.5s per line.
- **State Management:** Tracks current line index, auto-scroll status, and pacing variables.
- **UI Interaction:** Manages screen switching between Input and Prompter views.

### UI Structure (`index.html` & `style.css`)
- **Input Screen:** Large textarea for script entry with filter toggles.
- **Prompter Screen:** Three-line focus view (Previous, Current, Next) with centered typography.
- **Responsive Controls:** Bottom-anchored control bar for pacing, font size, and navigation.

## Building and Running
### Development
- `npm start`: Launch the Electron application in development mode. *(Note: Ensure this script is added to `package.json` if missing, or run `electron .` directly)*.

### Production
- `npm run package`: Builds a portable Windows executable using `electron-builder`. Output is located in the `dist/` or `dist-portable/` directory.

## Development Conventions
- **Vanilla First:** Avoid adding heavy frontend frameworks (React, Vue, etc.) to the renderer; keep logic in `app.js`.
- **Brutalist Aesthetic:** Maintain the high-contrast, industrial look. Use CSS variables for scaling and colors.
- **Keyboard-Centric:** All core features should be mapped to keyboard shortcuts (Arrows, Space, F, R, Esc).
- **Format Filtering:** When modifying the parser, ensure it respects both the legacy plain-text filtering and the newer Audio/Visual block logic.

---
© 2026 // NILVARCUS // [ CONTEXT SECURED ]
