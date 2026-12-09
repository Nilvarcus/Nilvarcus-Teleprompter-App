/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — APP LOGIC
   v1.1 — continuous stage, three scroll modes,
   offline voice sync.
   ═══════════════════════════════════════════════ */

'use strict';

const VM = window.VoiceMatch;
const bridge = window.nilvarcus || null;

// ── Elements ────────────────────────────────────────
const screenInput    = document.getElementById('screen-input');
const screenPrompter = document.getElementById('screen-prompter');

// Input screen
const scriptInput  = document.getElementById('script-input');
const charCount    = document.getElementById('char-count');
const filterToggle = document.getElementById('filter-toggle');
const blankToggle  = document.getElementById('blank-toggle');
const startBtn     = document.getElementById('start-btn');
const clearBtn     = document.getElementById('clear-btn');

// Prompter screen
const backBtn      = document.getElementById('back-btn');
const fullscreenBtn= document.getElementById('fullscreen-btn');
const fsIconExpand = document.getElementById('fs-icon-expand');
const fsIconCompress = document.getElementById('fs-icon-compress');

const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');
const parseBadge   = document.getElementById('parse-mode-badge');
const modeBadge    = document.getElementById('mode-badge');
const micBadge     = document.getElementById('mic-status-badge');

const stageViewport= document.getElementById('stage-viewport');
const stageDoc     = document.getElementById('stage-doc');

const prevBtn      = document.getElementById('prev-btn');
const nextBtn      = document.getElementById('next-btn');
const modeBtn      = document.getElementById('mode-btn');
const modeLabel    = document.getElementById('mode-label');
const modeIconManual = document.getElementById('mode-icon-manual');
const modeIconAuto   = document.getElementById('mode-icon-auto');
const modeIconVoice  = document.getElementById('mode-icon-voice');
const speedControl   = document.getElementById('speed-control');
const speedSlider    = document.getElementById('speed-slider');
const speedValue     = document.getElementById('speed-value');
const restartBtn     = document.getElementById('restart-btn');

const autoTimerEl  = document.getElementById('auto-timer');
const pacingGuide  = document.getElementById('pacing-guide');
const pacingFill   = document.getElementById('pacing-fill');

const fontSlider   = document.getElementById('font-slider');
const fontValue    = document.getElementById('font-value');

// Settings
const settingsModal      = document.getElementById('settings-modal');
const openSettingsBtn    = document.getElementById('open-settings-btn');
const closeSettingsBtn   = document.getElementById('close-settings-btn');
const resetKeybindsBtn   = document.getElementById('reset-keybinds-btn');
const saveSettingsBtn    = document.getElementById('save-settings-btn');
const keybindBtns        = document.querySelectorAll('.keybind-btn[data-action]');
const micDeviceSelect    = document.getElementById('mic-device-select');
const readingHighlightTgl= document.getElementById('reading-highlight-toggle');
const modelStatusEl      = document.getElementById('model-status');
const modelProgressFill  = document.getElementById('model-progress-fill');
const modelDownloadBtn   = document.getElementById('model-download-btn');

const toastEl = document.getElementById('toast');

// ── State ───────────────────────────────────────────
const STORE_KEYS = {
  keybinds:  'nilvarcus_keybinds',
  micDevice: 'nilvarcus_mic_device',
  highlight: 'nilvarcus_reading_highlight',
  fontSize:  'nilvarcus_font_size',
};

const state = {
  lines: [],          // parsed lines
  doc: null,          // voice-match document model
  engine: null,       // voice-match sync engine
  mode: 'manual',     // manual | auto | voice
  done: false,
};

// DOM refs per document element
let wordEls   = [];
let lineEls   = [];
let headerEls = [];

// Rendered cursor bookkeeping (so dimming only touches changed words)
const rendered = { word: -1, current: -1, activeLine: -1 };

// Scroll
let scrollY = 0;
let targetScroll = 0;
let viewRAF = null;

// Auto (WPM) mode
const auto = {
  active:   false,
  lineIndex: 0,
  elapsed:  0,
  duration: 0,
  lastTs:   0,
};

// Voice sync
const voice = {
  active:    false,
  starting:  false,
  stream:    null,
  ctx:       null,
  node:      null,
  source:    null,
  sink:      null,
  utterFed:  0,      // recognised words of the current utterance already fed
  lastAdvanceAt: 0,
};

// Bumped whenever a voice session starts/stops so late async work can bail out.
let voiceToken = 0;

const now = () => performance.now();

function clampNum(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

// ── Script Parsing ──────────────────────────────────

function hasSectionFormat(rawText) {
  return /^\*\*AUDIO\*\*\s*$/m.test(rawText) || /^\*\*VISUAL\*\*\s*$/m.test(rawText);
}

/**
 * Section-mode parser.
 * Includes markdown headers as { type: 'header', text } cut-point entries.
 * Extracts audio lines as { type: 'audio', text } — only from inside **AUDIO** blocks.
 * All **VISUAL** block content (bullets, timestamps, camera notes) is discarded.
 */
function parseSectionScript(rawText, skipBlanks) {
  const rawLines = rawText.split(/\r?\n/);
  const result = [];
  let inAudio = false;

  for (const raw of rawLines) {
    const trimmed = raw.trim();

    // ── Markdown headers → cut-point markers ──────────────
    if (/^#{1,6}\s/.test(trimmed)) {
      const headerText = trimmed.replace(/^#{1,6}\s+/, '').trim();
      result.push({ type: 'header', text: headerText });
      inAudio = false;
      continue;
    }

    // ── Section markers ───────────────────────────────────
    if (/^\*\*AUDIO\*\*\s*$/.test(trimmed)) { inAudio = true;  continue; }
    if (/^\*\*VISUAL\*\*\s*$/.test(trimmed)) { inAudio = false; continue; }

    if (/^---+$/.test(trimmed)) continue;
    if (!inAudio) continue;

    if (trimmed === '') {
      if (!skipBlanks) result.push({ type: 'audio', text: '' });
      continue;
    }

    if (/^\*\s/.test(trimmed)) continue;
    if (/^\*\(.*\)\*\s*$/.test(trimmed)) continue;
    if (/^\(.*\)\s*$/.test(trimmed)) continue;

    let clean = trimmed.replace(/\*\*([^*]+)\*\*/g, '$1');
    clean = clean.replace(/\*\([^)]*\)\*/g, '').trim();

    if (clean === '') continue;

    result.push({ type: 'audio', text: clean });
  }

  return result;
}

/**
 * Fallback plain-mode parser: bracket + parenthesis filtering.
 * Returns { type: 'audio', text } objects.
 */
function parsePlainScript(rawText, filterBrackets, skipBlanks) {
  const rawLines = rawText.split(/\r?\n/);
  const result = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();

    if (/^#{1,6}\s/.test(trimmed)) {
      const headerText = trimmed.replace(/^#{1,6}\s+/, '').trim();
      result.push({ type: 'header', text: headerText });
      continue;
    }

    if (skipBlanks && trimmed === '') continue;

    // We don't filter phonetic tags [Word: sound]
    if (filterBrackets && /^\[.*\]\s*$/.test(trimmed) && trimmed.indexOf(':') === -1) continue;
    if (filterBrackets && /^\(.*\)\s*$/.test(trimmed)) continue;

    if (trimmed === '') {
      result.push({ type: 'audio', text: '' });
      continue;
    }

    result.push({ type: 'audio', text: trimmed });
  }

  return result;
}

/**
 * Main parser entry point — auto-detects script format.
 * Returns { lines: Array<{type,text}>, mode: 'section' | 'plain' }
 */
function parseScript(rawText, filterBrackets, skipBlanks) {
  if (hasSectionFormat(rawText)) {
    return { lines: parseSectionScript(rawText, skipBlanks), mode: 'section' };
  }
  return { lines: parsePlainScript(rawText, filterBrackets, skipBlanks), mode: 'plain' };
}

// ── Input Screen Logic ──────────────────────────────

scriptInput.addEventListener('input', () => {
  const len = scriptInput.value.length;
  charCount.textContent = len === 0 ? '0 characters'
    : len === 1 ? '1 character'
    : `${len.toLocaleString()} characters`;

  const isEmpty = scriptInput.value.trim().length === 0;
  startBtn.disabled = isEmpty;
  clearBtn.disabled = isEmpty;
});

clearBtn.addEventListener('click', () => {
  scriptInput.value = '';
  scriptInput.dispatchEvent(new Event('input'));
});

startBtn.addEventListener('click', () => { launchPrompter(); });

scriptInput.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    if (!startBtn.disabled) launchPrompter();
  }
});

async function launchPrompter() {
  const parsed = parseScript(scriptInput.value, filterToggle.checked, blankToggle.checked);

  state.lines = parsed.lines.length
    ? parsed.lines
    : [{ type: 'audio', text: '(No audio lines found. Check your filter settings.)' }];

  state.doc = VM.buildDoc(state.lines);
  state.engine = VM.createSyncEngine(state.doc, { headerDwellMs: 1200 });
  state.mode = 'manual';
  state.done = false;

  buildStage();
  resetRenderedState();
  renderCursor(true);
  resetScroll(true);
  updateScrollTarget();
  updateProgress(state.engine.state(now()));

  parseBadge.textContent = parsed.mode === 'section' ? '⚡ Audio/Visual mode' : '◎ Filter mode';
  parseBadge.style.display = 'inline-flex';

  hideMicBadge();
  updateModeUI();

  screenInput.classList.remove('active');
  screenPrompter.classList.add('active');

  startViewLoop();
}

// ── Continuous Stage Build ──────────────────────────

function buildStage() {
  stageDoc.innerHTML = '';
  wordEls   = new Array(state.doc.totalWords);
  lineEls   = new Array(state.doc.lines.length);
  headerEls = new Array(state.doc.lines.length).fill(null);

  const frag = document.createDocumentFragment();

  for (const line of state.doc.lines) {
    const el = document.createElement('div');
    el.className = line.type === 'header' ? 'doc-line is-header' : 'doc-line';
    el.dataset.line = String(line.index);

    if (line.type === 'header') {
      const label = document.createElement('span');
      label.className = 'cut-label';
      label.textContent = '✂ CUT';
      const text = document.createElement('span');
      text.className = 'cut-text';
      text.textContent = line.text;
      el.append(label, text);
      headerEls[line.index] = el;
    } else {
      if (!line.wordCount) el.classList.add('is-empty');

      for (let i = 0; i < line.wordCount; i++) {
        const word = state.doc.words[line.wordStart + i];
        const span = document.createElement('span');
        span.className = 'w';
        span.dataset.w = String(word.index);

        if (word.phonetic) {
          const hint = document.createElement('span');
          hint.className = 'phonetic';
          hint.textContent = word.phonetic;
          span.appendChild(hint);
        }
        span.appendChild(document.createTextNode(word.text));

        wordEls[word.index] = span;
        el.appendChild(span);
        if (i < line.wordCount - 1) el.appendChild(document.createTextNode(' '));
      }
    }

    lineEls[line.index] = el;
    frag.appendChild(el);
  }

  stageDoc.appendChild(frag);

  // Extras added by the renderer for the last line ("done" marker).
  applyReadingHighlight();
}

function resetRenderedState() {
  rendered.word = -1;
  rendered.current = -1;
  rendered.activeLine = -1;
  for (const el of wordEls) {
    if (el) el.classList.remove('spoken', 'current');
  }
  for (const el of headerEls) {
    if (el) el.classList.remove('passed');
  }
}

// ── Cursor Rendering ────────────────────────────────

function renderCursor(force = false) {
  if (!state.engine) return;
  const st = state.engine.state(now());
  state.done = st.done;

  // 1. Dim every word before the cursor. Only touch the changed range.
  const spokenUpTo = Math.min(st.wordIndex, state.doc.totalWords);
  if (force || spokenUpTo < rendered.word) {
    for (let i = 0; i < wordEls.length; i++) {
      const el = wordEls[i];
      if (!el) continue;
      el.classList.toggle('spoken', i < spokenUpTo);
    }
  } else {
    for (let i = rendered.word; i < spokenUpTo; i++) {
      const el = wordEls[i];
      if (el) el.classList.add('spoken');
    }
  }

  // 2. Accent highlight on the word being read.
  const showHighlight = !st.done && st.activeLineType === 'audio';
  const currentWord = showHighlight ? st.wordIndex : -1;
  if (currentWord !== rendered.current || force) {
    if (rendered.current >= 0 && wordEls[rendered.current]) {
      wordEls[rendered.current].classList.remove('current');
    }
    if (currentWord >= 0 && currentWord < wordEls.length && wordEls[currentWord]) {
      wordEls[currentWord].classList.add('current');
    }
    rendered.current = currentWord;
  }

  // 3. CUT headers dim once the active line moves past them.
  if (force || st.activeLine !== rendered.activeLine) {
    for (let i = 0; i < headerEls.length; i++) {
      const el = headerEls[i];
      if (el) el.classList.toggle('passed', i < st.activeLine);
    }
    rendered.activeLine = st.activeLine;
  }

  rendered.word = spokenUpTo;
  updateProgress(st);
}

function updateProgress(st) {
  const totalWords = state.doc.totalWords;
  const pct = totalWords ? clampNum((st.wordIndex / totalWords) * 100, 0, 100) : 0;
  progressFill.style.width = `${pct.toFixed(2)}%`;

  const totalLines = state.doc.lines.length || 1;
  const linePos = clampNum(st.activeLine + 1, 1, totalLines);
  progressText.textContent = `SYS // ${linePos}/${totalLines}`;
}

// ── Scroll Engine ───────────────────────────────────

function resetScroll(instant = false) {
  targetScroll = 0;
  scrollY = 0;
  stageDoc.style.transform = 'translate3d(0, 0, 0)';
  if (!instant) updateScrollTarget();
}

/** Element the view should sit under the reading anchor. */
function anchorEl(st) {
  if ((st.dwelling || st.forced) && headerEls[st.activeLine]) return headerEls[st.activeLine];
  if (st.done) {
    const last = wordEls[wordEls.length - 1];
    if (last) return last;
  }
  const word = wordEls[st.wordIndex];
  if (word) return word;
  return lineEls[st.activeLine] || null;
}

function updateScrollTarget() {
  if (!state.engine || !state.doc) return;
  const st = state.engine.state(now());
  const el = anchorEl(st);
  if (!el) return;

  const elRect  = el.getBoundingClientRect();
  const docRect = stageDoc.getBoundingClientRect();
  const viewRect = stageViewport.getBoundingClientRect();

  const topInDoc = elRect.top - docRect.top;       // translate-invariant
  const anchorPx = viewRect.height * 0.38;         // reading anchor (38% height)

  const maxScroll = Math.max(0, stageDoc.scrollHeight - viewRect.height);
  targetScroll = clampNum(topInDoc + elRect.height / 2 - anchorPx, 0, maxScroll);
}

function scrollStep() {
  const diff = targetScroll - scrollY;
  if (Math.abs(diff) < 0.25) {
    if (scrollY !== targetScroll) {
      scrollY = targetScroll;
      stageDoc.style.transform = `translate3d(0, ${-scrollY.toFixed(2)}px, 0)`;
    }
    return;
  }
  scrollY += diff * 0.12;
  stageDoc.style.transform = `translate3d(0, ${-scrollY.toFixed(2)}px, 0)`;
}

function startViewLoop() {
  stopViewLoop();
  const frame = (ts) => {
    viewRAF = requestAnimationFrame(frame);

    if (state.mode === 'auto' && auto.active) autoStep(ts);

    if (state.engine && state.engine.tick(now())) {
      renderCursor(false);
      updateScrollTarget();
    }

    // Voice mode: fade the badge while the recognizer is simply idle.
    scrollStep();
  };
  viewRAF = requestAnimationFrame(frame);
}

function stopViewLoop() {
  if (viewRAF) { cancelAnimationFrame(viewRAF); viewRAF = null; }
}

// ── Manual navigation ───────────────────────────────

function goNextLine() {
  if (!state.engine) return;
  if (state.mode === 'auto') { advanceAutoLine(); return; }
  const before = state.engine.cursor;
  state.engine.moveLine(1, now());
  if (state.engine.cursor !== before) afterCursorMove();
}

function goPrevLine() {
  if (!state.engine) return;
  if (state.mode === 'auto') return;
  const before = state.engine.cursor;
  state.engine.moveLine(-1, now());
  if (state.engine.cursor !== before) afterCursorMove();
}

function afterCursorMove() {
  renderCursor(false);
  updateScrollTarget();
}

function restartScript() {
  if (!state.engine) return;
  state.engine.reset(now());
  resetRenderedState();
  renderCursor(true);
  resetScroll(true);
  if (state.mode === 'auto') {
    auto.lineIndex = 0;
    startAuto();
  }
  updateScrollTarget();
}

function triggerFlub() {
  document.body.classList.add('flub-flash');
  setTimeout(() => document.body.classList.remove('flub-flash'), 300);

  if (!state.engine) return;

  if (state.mode === 'auto') {
    auto.lineIndex = Math.max(0, auto.lineIndex - 1);
    const line = state.doc.lines[auto.lineIndex];
    if (line) {
      if (line.type === 'header') state.engine.focusLine(auto.lineIndex);
      else {
        const word = state.doc.words[line.wordStart];
        state.engine.setCursor(word ? word.tokenStart : line.tokenStart, now(), true);
      }
    }
    auto.elapsed = 0;
    auto.duration = lineDuration(auto.lineIndex);
    auto.lastTs = now();
    renderCursor(true);
    updateScrollTarget();
    return;
  }

  state.engine.moveLine(-1, now());
  if (state.mode === 'voice') resetUtteranceTracking();
  renderCursor(false);
  updateScrollTarget();
}

prevBtn.addEventListener('click', () => { if (state.mode !== 'auto') goPrevLine(); });
nextBtn.addEventListener('click', () => { goNextLine(); });
restartBtn.addEventListener('click', restartScript);

// ── Mode cycling ────────────────────────────────────

function cycleMode() {
  const order = ['manual', 'auto', 'voice'];
  const idx = order.indexOf(state.mode);
  setMode(order[(idx + 1) % order.length]);
}

function setMode(mode) {
  if (mode === state.mode) return;
  const previous = state.mode;
  state.mode = mode;

  if (previous === 'auto') stopAuto();
  if (previous === 'voice') exitVoiceMode();

  if (mode === 'auto') startAuto();
  if (mode === 'voice') enterVoiceMode();

  updateModeUI();
}

function updateModeUI() {
  const mode = state.mode;
  modeLabel.textContent = mode === 'manual' ? 'Manual' : mode === 'auto' ? 'Auto' : 'Voice';

  if (modeBadge) {
    modeBadge.textContent = mode === 'manual' ? 'MANUAL' : mode === 'auto' ? 'AUTO' : 'VOICE';
    modeBadge.classList.toggle('auto', mode === 'auto');
    modeBadge.classList.toggle('voice', mode === 'voice');
  }

  modeBtn.classList.toggle('auto-active', mode === 'auto');
  modeBtn.classList.toggle('voice-active', mode === 'voice');

  modeIconManual.classList.toggle('active', mode === 'manual');
  modeIconAuto.classList.toggle('active', mode === 'auto');
  modeIconVoice.classList.toggle('active', mode === 'voice');

  speedControl.classList.toggle('enabled', mode !== 'voice');
  speedControl.classList.toggle('disabled', mode === 'voice');

  if (mode === 'auto') {
    prevBtn.style.opacity = '0.3';
    prevBtn.style.pointerEvents = 'none';
  } else {
    prevBtn.style.opacity = '';
    prevBtn.style.pointerEvents = '';
  }

  if (mode !== 'auto') {
    autoTimerEl.classList.remove('visible');
    pacingGuide.classList.remove('visible');
  }

  peekControls();
}

// ── Auto (WPM) mode ─────────────────────────────────

function wpm() {
  return parseInt(speedSlider.value, 10) || 150;
}

function lineDuration(lineIndex) {
  const line = state.doc && state.doc.lines[lineIndex];
  if (!line) return 1500;
  if (line.type === 'header') return 2500;
  if (!line.wordCount) return 1200;
  return Math.max(1500, (line.wordCount / wpm()) * 60000);
}

function startAuto() {
  if (!state.doc || !state.doc.lines.length) return;

  const st = state.engine.state(now());
  // If a CUT banner is on screen (script start / voice dwell), give it its pause.
  const startLine = st.dwelling ? st.activeLine : st.targetLine;

  auto.active = true;
  auto.lineIndex = startLine;
  auto.elapsed = 0;
  auto.duration = lineDuration(auto.lineIndex);
  auto.lastTs = 0;

  const line = state.doc.lines[auto.lineIndex];
  if (line && line.type === 'header') state.engine.focusLine(auto.lineIndex);
  else if (line) {
    const word = state.doc.words[line.wordStart];
    state.engine.setCursor(word ? word.tokenStart : line.tokenStart, now(), true);
  }

  autoTimerEl.classList.add('visible');
  pacingGuide.classList.add('visible');
  pacingFill.style.transform = 'scaleX(0)';

  renderCursor(false);
  updateScrollTarget();
}

function stopAuto() {
  auto.active = false;
  auto.lastTs = 0;
  pacingFill.style.transform = 'scaleX(0)';
  autoTimerEl.classList.remove('visible');
  pacingGuide.classList.remove('visible');
}

function autoStep(ts) {
  if (!auto.lastTs) { auto.lastTs = ts; return; }
  const dt = Math.min(250, ts - auto.lastTs); // clamp after window sleeps
  auto.lastTs = ts;
  auto.elapsed += dt;

  const line = state.doc.lines[auto.lineIndex];
  if (!line) { stopAuto(); return; }

  if (auto.elapsed >= auto.duration) {
    advanceAutoLine();
    return;
  }

  const progress = auto.duration ? auto.elapsed / auto.duration : 0;
  pacingFill.style.transform = `scaleX(${progress.toFixed(4)})`;
  const remaining = Math.max(0, auto.duration - auto.elapsed) / 1000;
  autoTimerEl.textContent = `[ ${remaining.toFixed(1)}S ]`;

  if (line.type === 'audio' && line.wordCount) {
    const inLine = Math.min(line.wordCount - 1, Math.floor(progress * line.wordCount));
    const word = state.doc.words[line.wordStart + inLine];
    if (word && state.engine.cursor !== word.tokenStart) {
      state.engine.setCursor(word.tokenStart, now(), true);
      renderCursor(false);
      updateScrollTarget();
    }
  }
}

function advanceAutoLine() {
  if (!auto.active) return;
  auto.lineIndex += 1;

  if (auto.lineIndex >= state.doc.lines.length) {
    finishAuto();
    return;
  }

  auto.elapsed = 0;
  auto.duration = lineDuration(auto.lineIndex);
  pacingFill.style.transform = 'scaleX(0)';

  const line = state.doc.lines[auto.lineIndex];
  if (line.type === 'header') {
    state.engine.focusLine(auto.lineIndex);
  } else {
    const word = state.doc.words[line.wordStart];
    state.engine.setCursor(word ? word.tokenStart : line.tokenStart, now(), true);
  }

  renderCursor(false);
  updateScrollTarget();
}

function finishAuto() {
  stopAuto();
  state.engine.setCursor(state.doc.totalTokens, now(), true);
  renderCursor(true);
  updateScrollTarget();
}

// ── Voice capture (renderer side) ───────────────────

const TARGET_RATE = 16000;

function setMicBadge(label, cls) {
  micBadge.textContent = label;
  micBadge.className = `parse-badge mic-badge${cls ? ` ${cls}` : ''}`;
  micBadge.style.display = 'inline-flex';
}

function hideMicBadge() {
  micBadge.style.display = 'none';
  micBadge.className = 'parse-badge mic-badge';
}

function savedMicDevice() {
  try { return localStorage.getItem(STORE_KEYS.micDevice) || ''; } catch (_) { return ''; }
}

async function enterVoiceMode() {
  if (voice.active || voice.starting) return;
  voice.starting = true;
  const token = ++voiceToken;
  setMicBadge('MIC…', 'hold');

  try {
    if (!bridge || !bridge.voice) throw new Error('Voice bridge unavailable in this build.');

    const status = await bridge.voice.status();
    if (token !== voiceToken) return;

    if (!status.ready) {
      setMicBadge('MODEL', 'hold');
      showToast('Downloading speech model (~40 MB)…');
      const res = await bridge.voice.ensureModel();
      if (token !== voiceToken) return;
      if (!res || !res.ready) throw new Error((res && res.error) || 'Speech model could not be installed.');
    }

    const started = await bridge.voice.start();
    if (token !== voiceToken) {
      if (bridge && bridge.voice) bridge.voice.stop().catch(() => {});
      return;
    }
    if (!started || !started.ok) throw new Error((started && started.error) || 'Recognizer did not start.');

    await startCapture();
    if (token !== voiceToken) {
      // Mode changed while the microphone was spinning up — tear it down.
      await stopCapture();
      if (bridge && bridge.voice) bridge.voice.stop().catch(() => {});
      return;
    }

    voice.active = true;
    voice.lastAdvanceAt = now();
    setMicBadge('LISTENING', 'active');
  } catch (err) {
    console.error('[voice]', err);
    if (token !== voiceToken) {
      await stopCapture();
      if (bridge && bridge.voice) bridge.voice.stop().catch(() => {});
      return;
    }
    voice.active = false;
    setMicBadge('MIC ERROR', 'error');
    showToast(err && err.message ? err.message : 'Microphone unavailable', true);
    await stopCapture();
    if (bridge && bridge.voice) bridge.voice.stop().catch(() => {});
    // Voice mode stays selected; manual navigation still works.
  } finally {
    if (token === voiceToken) voice.starting = false;
  }
}

function exitVoiceMode() {
  voiceToken++;
  voice.active = false;
  voice.starting = false;
  resetUtteranceTracking();
  stopCapture();
  if (bridge && bridge.voice) bridge.voice.stop().catch(() => {});
  hideMicBadge();
}

async function startCapture() {
  const deviceId = savedMicDevice();
  const audioConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: true,
    channelCount: 1,
  };
  if (deviceId) audioConstraints.deviceId = { exact: deviceId };

  voice.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });

  let ctx;
  try { ctx = new AudioContext({ sampleRate: TARGET_RATE }); }
  catch (_) { ctx = new AudioContext(); }
  voice.ctx = ctx;
  if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (_) {} }

  voice.source = ctx.createMediaStreamSource(voice.stream);
  voice.sink = ctx.createGain();
  voice.sink.gain.value = 0;
  voice.sink.connect(ctx.destination);

  // Preferred: AudioWorklet (source is fetched from disk via the bridge so
  // it also works when the page is loaded from file://).
  try {
    if (!ctx.audioWorklet) throw new Error('AudioWorklet unsupported');

    const source = await bridge.voice.workletSource();
    if (!source) throw new Error('Worklet source unavailable');

    const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }

    const node = new AudioWorkletNode(ctx, 'pcm-downsampler', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      processorOptions: { targetRate: TARGET_RATE },
    });
    node.port.onmessage = (event) => sendPcm(event.data);
    voice.source.connect(node);
    node.connect(voice.sink);
    voice.node = node;
  } catch (err) {
    console.warn('[voice] AudioWorklet unavailable, falling back to ScriptProcessor', err);
    attachScriptProcessorFallback(ctx, voice.source, voice.sink);
  }
}

/** Deprecated-but-reliable fallback path for file:// worklet restrictions. */
function attachScriptProcessorFallback(ctx, source, sink) {
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const ratio = ctx.sampleRate / TARGET_RATE;
  const chunk = 1600;
  let out = new Int16Array(chunk);
  let outAt = 0;
  let phase = 0;
  let prevSample = 0;

  node.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    const len = input.length;

    while (phase < len) {
      const i0 = Math.floor(phase);
      const frac = phase - i0;
      const s0 = i0 < 0 ? prevSample : input[i0];
      const s1 = i0 + 1 >= len ? input[len - 1] : input[i0 + 1];
      const sample = s0 + (s1 - s0) * frac;
      out[outAt++] = sample < 0
        ? Math.max(-32768, Math.round(sample * 0x8000))
        : Math.min(32767, Math.round(sample * 0x7fff));
      phase += ratio;

      if (outAt >= chunk) {
        sendPcm(out.slice(0, outAt));
        outAt = 0;
      }
    }

    phase -= len;
    prevSample = input[len - 1];
  };

  source.connect(node);
  node.connect(sink);
  voice.node = node;
}

function sendPcm(int16) {
  if (!voice.ctx || !int16 || !int16.length) return;
  if (!bridge || !bridge.voice) return;
  const copy = int16.slice();
  bridge.voice.feed(copy.buffer);
}

async function stopCapture() {
  try {
    if (voice.node) {
      if (voice.node.port) voice.node.port.onmessage = null;
      if (voice.node.onaudioprocess !== undefined) voice.node.onaudioprocess = null;
      try { voice.node.disconnect(); } catch (_) {}
    }
  } catch (_) {}
  voice.node = null;

  try { if (voice.source) voice.source.disconnect(); } catch (_) {}
  voice.source = null;

  try { if (voice.sink) voice.sink.disconnect(); } catch (_) {}
  voice.sink = null;

  if (voice.ctx) {
    try { await voice.ctx.close(); } catch (_) {}
    voice.ctx = null;
  }

  if (voice.stream) {
    for (const track of voice.stream.getTracks()) {
      try { track.stop(); } catch (_) {}
    }
    voice.stream = null;
  }
}

// ── Voice → cursor ──────────────────────────────────

function resetUtteranceTracking() {
  voice.utterFed = 0;
}

/**
 * Vosk emits progressively longer partials for one utterance and a final
 * transcript when a silence boundary is hit. Feed only the newly appended
 * words of a partial, and the remaining words when the final lands.
 */
function handleRecognizedText(text, isFinal) {
  if (!text || !state.engine || !voice.active) return;
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return;

  let fresh = [];
  if (isFinal) {
    fresh = words.slice(Math.min(voice.utterFed, words.length));
    voice.utterFed = 0;
  } else {
    if (words.length > voice.utterFed) {
      fresh = words.slice(voice.utterFed);
      voice.utterFed = words.length;
    }
  }

  if (!fresh.length) return;

  const res = state.engine.feed(fresh.join(' '), now());
  const st = state.engine.state(now());

  if (st.done) {
    renderCursor(false);
    updateScrollTarget();
    setMicBadge('END', 'hold');
    return;
  }

  if (res.advanced) {
    voice.lastAdvanceAt = now();
    renderCursor(false);
    updateScrollTarget();
    if (res.resynced) setMicBadge('SYNC JUMP', 'hold');
    else setMicBadge('LISTENING', 'active');
  } else if (now() - voice.lastAdvanceAt > 450) {
    // Hold the badge steady for short unmatched blips; only linger on real stalls.
    setMicBadge('HOLD', 'hold');
  }
}

// ── Back / lifecycle ────────────────────────────────

function goBackToInput() {
  stopAuto();
  exitVoiceMode();
  stopViewLoop();

  state.mode = 'manual';
  state.engine = null;
  state.doc = null;
  state.done = false;

  screenPrompter.classList.remove('active');
  screenInput.classList.add('active');
}

backBtn.addEventListener('click', goBackToInput);

// ── Fullscreen ──────────────────────────────────────

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

fullscreenBtn.addEventListener('click', toggleFullscreen);

document.addEventListener('fullscreenchange', () => {
  const isFs = !!document.fullscreenElement;
  fsIconExpand.style.display   = isFs ? 'none'  : '';
  fsIconCompress.style.display = isFs ? '' : 'none';
  setTimeout(updateScrollTarget, 120);
});

// ── Settings: reading highlight + mic device + model ─

function applyReadingHighlight() {
  let enabled = true;
  try {
    const saved = localStorage.getItem(STORE_KEYS.highlight);
    if (saved !== null) enabled = saved === '1';
  } catch (_) {}
  stageDoc.classList.toggle('no-highlight', !enabled);
  if (readingHighlightTgl) readingHighlightTgl.checked = enabled;
}

if (readingHighlightTgl) {
  readingHighlightTgl.addEventListener('change', () => {
    const enabled = readingHighlightTgl.checked;
    try { localStorage.setItem(STORE_KEYS.highlight, enabled ? '1' : '0'); } catch (_) {}
    stageDoc.classList.toggle('no-highlight', !enabled);
  });
}

async function populateMicDevices() {
  if (!micDeviceSelect) return;
  const current = savedMicDevice();

  let devices = [];
  try { devices = await navigator.mediaDevices.enumerateDevices(); }
  catch (_) { devices = []; }

  const inputs = devices.filter(d => d.kind === 'audioinput');
  micDeviceSelect.innerHTML = '';

  const def = document.createElement('option');
  def.value = '';
  def.textContent = 'System default';
  micDeviceSelect.appendChild(def);

  inputs.forEach((device, i) => {
    const opt = document.createElement('option');
    opt.value = device.deviceId;
    opt.textContent = device.label || `Microphone ${i + 1}`;
    micDeviceSelect.appendChild(opt);
  });

  micDeviceSelect.value = inputs.some(d => d.deviceId === current) ? current : '';
}

if (micDeviceSelect) {
  micDeviceSelect.addEventListener('change', async () => {
    try { localStorage.setItem(STORE_KEYS.micDevice, micDeviceSelect.value); } catch (_) {}
    if (state.mode === 'voice' && voice.active) {
      await stopCapture();
      if (bridge && bridge.voice) bridge.voice.stop().catch(() => {});
      voice.active = false;
      enterVoiceMode();
    }
  });
}

function renderModelStatus(info) {
  if (!modelStatusEl) return;
  const status = info && info.status ? info.status : 'missing';
  const percent = clampNum((info && info.percent) || 0, 0, 100);

  modelStatusEl.className = 'model-status';
  modelProgressFill.style.width = `${percent}%`;

  switch (status) {
    case 'ready':
      modelStatusEl.textContent = 'READY // OFFLINE';
      modelStatusEl.classList.add('ready');
      modelProgressFill.style.width = '100%';
      modelDownloadBtn.style.display = 'none';
      break;
    case 'downloading':
      modelStatusEl.textContent = `${percent}% // ${info.message || 'DOWNLOADING'}`;
      modelDownloadBtn.style.display = 'none';
      break;
    case 'extracting':
      modelStatusEl.textContent = 'INSTALLING…';
      modelDownloadBtn.style.display = 'none';
      break;
    case 'error':
      modelStatusEl.textContent = info.error || 'DOWNLOAD FAILED';
      modelStatusEl.classList.add('error');
      modelDownloadBtn.textContent = 'Retry download';
      modelDownloadBtn.style.display = 'inline-block';
      break;
    default:
      modelStatusEl.textContent = 'NOT INSTALLED // ~40 MB';
      modelDownloadBtn.textContent = 'Download model';
      modelDownloadBtn.style.display = 'inline-block';
      break;
  }
}

async function refreshModelStatus() {
  if (!bridge || !bridge.voice) {
    if (modelStatusEl) {
      modelStatusEl.textContent = 'VOICE BRIDGE UNAVAILABLE';
      modelStatusEl.className = 'model-status error';
    }
    return;
  }
  try { renderModelStatus(await bridge.voice.status()); }
  catch (err) {
    if (modelStatusEl) {
      modelStatusEl.textContent = err.message || 'STATUS UNAVAILABLE';
      modelStatusEl.className = 'model-status error';
    }
  }
}

if (modelDownloadBtn) {
  modelDownloadBtn.addEventListener('click', async () => {
    if (!bridge || !bridge.voice) return;
    modelDownloadBtn.style.display = 'none';
    modelStatusEl.textContent = 'STARTING…';
    await bridge.voice.ensureModel();
    refreshModelStatus();
  });
}

if (bridge && bridge.voice) {
  bridge.voice.onModelProgress((info) => renderModelStatus(info));
  bridge.voice.onPartial(({ text }) => handleRecognizedText(text, false));
  bridge.voice.onFinal(({ text }) => handleRecognizedText(text, true));
  bridge.voice.onStatus((info) => {
    if (!info) return;
    if (info.state === 'error') {
      setMicBadge('MIC ERROR', 'error');
      showToast(info.message || 'Speech recognizer error', true);
    }
  });
}

// ── Settings & Keybinds ─────────────────────────────

const defaultKeybinds = {
  next: ['ArrowRight', 'ArrowDown'],
  prev: ['ArrowLeft', 'ArrowUp'],
  toggleMode: [' '],
  flub: ['Backspace'],
  restart: ['r', 'R'],
  fullscreen: ['f', 'F'],
  back: ['Escape'],
};

let currentKeybinds = { ...defaultKeybinds };
let listeningForAction = null;

try {
  const saved = localStorage.getItem(STORE_KEYS.keybinds);
  if (saved) {
    const parsed = JSON.parse(saved);
    currentKeybinds = { ...defaultKeybinds, ...parsed };
  }
} catch (e) {
  console.error('Error loading keybinds', e);
}

function updateKeybindLabels() {
  keybindBtns.forEach(btn => {
    const action = btn.getAttribute('data-action');
    const keys = currentKeybinds[action] || [];
    btn.textContent = keys.map(k => k === ' ' ? 'Space' : k).join(' / ');
  });
}

if (openSettingsBtn) {
  openSettingsBtn.addEventListener('click', () => {
    updateKeybindLabels();
    settingsModal.classList.add('active');
    populateMicDevices();
    refreshModelStatus();
  });

  closeSettingsBtn.addEventListener('click', () => {
    listeningForAction = null;
    keybindBtns.forEach(b => b.classList.remove('listening'));
    settingsModal.classList.remove('active');
  });

  saveSettingsBtn.addEventListener('click', () => {
    localStorage.setItem(STORE_KEYS.keybinds, JSON.stringify(currentKeybinds));
    listeningForAction = null;
    keybindBtns.forEach(b => b.classList.remove('listening'));
    settingsModal.classList.remove('active');
  });

  resetKeybindsBtn.addEventListener('click', () => {
    currentKeybinds = { ...defaultKeybinds };
    updateKeybindLabels();
    listeningForAction = null;
    keybindBtns.forEach(b => b.classList.remove('listening'));
  });

  keybindBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      keybindBtns.forEach(b => b.classList.remove('listening'));
      listeningForAction = btn.getAttribute('data-action');
      btn.classList.add('listening');
      btn.textContent = 'Press any key...';
    });
  });
}

// ── Keyboard Shortcuts ──────────────────────────────

document.addEventListener('keydown', (e) => {
  // Keybind mapping capture
  if (listeningForAction) {
    e.preventDefault();
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;

    currentKeybinds[listeningForAction] = [e.key];
    listeningForAction = null;
    updateKeybindLabels();
    keybindBtns.forEach(b => b.classList.remove('listening'));
    return;
  }

  const onSettings = settingsModal && settingsModal.classList.contains('active');
  if (onSettings) {
    if (e.key === 'Escape' && closeSettingsBtn) closeSettingsBtn.click();
    return;
  }

  const onPrompter = screenPrompter.classList.contains('active');
  const onInput    = screenInput.classList.contains('active');

  // ── Input screen shortcuts ──
  if (onInput) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!startBtn.disabled) launchPrompter();
    }
    return; // don't interfere with typing in textarea
  }

  // ── Prompter screen shortcuts ──
  if (!onPrompter) return;

  // Any shortcut also brings the console strip up briefly.
  peekControls();

  const key = e.key;

  if (currentKeybinds.next.includes(key)) {
    e.preventDefault();
    goNextLine();
  } else if (currentKeybinds.prev.includes(key)) {
    e.preventDefault();
    if (state.mode !== 'auto') goPrevLine();
  } else if (currentKeybinds.flub.includes(key)) {
    e.preventDefault();
    triggerFlub();
  } else if (currentKeybinds.toggleMode.includes(key)) {
    e.preventDefault();
    cycleMode();
  } else if (currentKeybinds.fullscreen.includes(key)) {
    if (!e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      toggleFullscreen();
    }
  } else if (currentKeybinds.restart.includes(key)) {
    if (!e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      restartScript();
    }
  } else if (currentKeybinds.back.includes(key)) {
    e.preventDefault();
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      goBackToInput();
    }
  }
});

// ── Mouse Button Shortcuts ──────────────────────────

document.addEventListener('mousedown', (e) => {
  // Only capture middle click (1), or extra buttons like Mouse 4 (3), Mouse 5 (4)
  if (e.button === 0 || e.button === 2) return;

  const keyName = `Mouse ${e.button}`;

  if (listeningForAction) {
    e.preventDefault();
    currentKeybinds[listeningForAction] = [keyName];
    listeningForAction = null;
    updateKeybindLabels();
    keybindBtns.forEach(b => b.classList.remove('listening'));
    return;
  }

  const onSettings = settingsModal && settingsModal.classList.contains('active');
  if (onSettings) return;

  const onPrompter = screenPrompter.classList.contains('active');
  if (!onPrompter) return;

  if (currentKeybinds.next.includes(keyName)) {
    e.preventDefault();
    goNextLine();
  } else if (currentKeybinds.prev.includes(keyName)) {
    e.preventDefault();
    if (state.mode !== 'auto') goPrevLine();
  } else if (currentKeybinds.flub.includes(keyName)) {
    e.preventDefault();
    triggerFlub();
  } else if (currentKeybinds.toggleMode.includes(keyName)) {
    e.preventDefault();
    cycleMode();
  } else if (currentKeybinds.fullscreen.includes(keyName)) {
    e.preventDefault();
    toggleFullscreen();
  } else if (currentKeybinds.restart.includes(keyName)) {
    e.preventDefault();
    restartScript();
  } else if (currentKeybinds.back.includes(keyName)) {
    e.preventDefault();
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      goBackToInput();
    }
  }
});

// ── Toast + misc UI ─────────────────────────────────

let toastTimer = null;
function showToast(message, isError = false) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.toggle('error', !!isError);
  toastEl.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3200);
}

modeBtn.addEventListener('click', cycleMode);

// Controls fade out while reading and peek back on mouse/key activity.
const controlsBar = document.querySelector('.controls-bar');
let peekTimer = null;
let lastPeekAt = 0;

function peekControls(ms = 1600) {
  if (!controlsBar) return;
  controlsBar.classList.add('peek');
  if (peekTimer) clearTimeout(peekTimer);
  peekTimer = setTimeout(() => controlsBar.classList.remove('peek'), ms);
}

document.addEventListener('mousemove', () => {
  if (!screenPrompter.classList.contains('active')) return;
  const t = now();
  if (t - lastPeekAt < 350) return;
  lastPeekAt = t;
  peekControls();
});

speedSlider.addEventListener('input', () => {
  speedValue.textContent = speedSlider.value;
  if (state.mode === 'auto' && auto.active) {
    // Keep relative progress when the pace changes mid-line.
    const ratio = auto.duration ? auto.elapsed / auto.duration : 0;
    auto.duration = lineDuration(auto.lineIndex);
    auto.elapsed = clampNum(ratio * auto.duration, 0, auto.duration);
  }
});

fontSlider.addEventListener('input', () => {
  fontValue.textContent = fontSlider.value;
  document.documentElement.style.setProperty('--current-font-size', `${fontSlider.value}px`);
  try { localStorage.setItem(STORE_KEYS.fontSize, fontSlider.value); } catch (_) {}
  updateScrollTarget();
});

window.addEventListener('resize', updateScrollTarget);
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', () => {
    if (settingsModal && settingsModal.classList.contains('active')) populateMicDevices();
  });
}

// ── Initial State ───────────────────────────────────

speedValue.textContent = speedSlider.value;

try {
  const savedFont = localStorage.getItem(STORE_KEYS.fontSize);
  if (savedFont) {
    fontSlider.value = savedFont;
    fontValue.textContent = savedFont;
    document.documentElement.style.setProperty('--current-font-size', `${savedFont}px`);
  }
} catch (_) {}

applyReadingHighlight();

// Layout depends on the loaded webfont; re-anchor once it is ready.
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => updateScrollTarget()).catch(() => {});
}