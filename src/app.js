/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — APP LOGIC
   ═══════════════════════════════════════════════ */

'use strict';

// ── Elements ────────────────────────────────────────
const screenInput    = document.getElementById('screen-input');
const screenPrompter = document.getElementById('screen-prompter');

// Input screen
const scriptInput  = document.getElementById('script-input');
const charCount    = document.getElementById('char-count');
const filterToggle = document.getElementById('filter-toggle');
const blankToggle  = document.getElementById('blank-toggle');
const micToggle    = document.getElementById('mic-toggle');
const startBtn     = document.getElementById('start-btn');
const clearBtn     = document.getElementById('clear-btn');

// Prompter screen
const backBtn      = document.getElementById('back-btn');
const fullscreenBtn= document.getElementById('fullscreen-btn');
const fsIconExpand = document.getElementById('fs-icon-expand');
const fsIconCompress = document.getElementById('fs-icon-compress');

const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');

const linePrev     = document.getElementById('line-prev');
const lineCurrent  = document.getElementById('line-current');
const lineNext     = document.getElementById('line-next');
const stage        = document.querySelector('.stage');

const prevBtn      = document.getElementById('prev-btn');
const nextBtn      = document.getElementById('next-btn');
const modeBtn      = document.getElementById('mode-btn');
const modeLabel    = document.getElementById('mode-label');
const modeIconManual = document.getElementById('mode-icon-manual');
const modeIconAuto  = document.getElementById('mode-icon-auto');
const speedControl = document.getElementById('speed-control');
const speedSlider  = document.getElementById('speed-slider');
const speedValue   = document.getElementById('speed-value');
const restartBtn   = document.getElementById('restart-btn');

const autoIndicator  = document.getElementById('auto-indicator');
const autoRingFill   = document.getElementById('auto-ring-fill');
const autoTimerEl    = document.getElementById('auto-timer');
const pacingGuide    = document.getElementById('pacing-guide');
const pacingFill     = document.getElementById('pacing-fill');
const micStatusBadge = document.getElementById('mic-status-badge');

const fontSlider     = document.getElementById('font-slider');
const fontValue      = document.getElementById('font-value');

// ── State ───────────────────────────────────────────
let lines        = [];   // filtered audio lines
let currentIndex = 0;
let isAutoMode   = false;
let autoProgress = 0;    // 0..1, for ring animation
let autoRAF      = null;
let autoStartTime= 0;
let autoDuration = 0;    // ms per line
let lastFrameTime= 0;

// Mic logic
let audioContext   = null;
let analyser       = null;
let microphone     = null;
let audioDataArray = null;
let isMicListening = false;
let lastSpokeTime  = 0;
let micStream      = null;

// ── Script Parsing ──────────────────────────────────

function hasSectionFormat(rawText) {
  return /^\*\*AUDIO\*\*\s*$/m.test(rawText) || /^\*\*VISUAL\*\*\s*$/m.test(rawText);
}

function splitIntoPhrases(text) {
  const parts = text.split(/([,.!?;:]+[\s]+|[\u2014]+\s*|--\s*)/);
  const result = [];
  let current = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    current += part;
    if (/([,.!?;:]+[\s]+|[\u2014]+\s*|--\s*)/.test(part)) {
      result.push(current.trim());
      current = '';
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

function applyPhonetics(text) {
  // Looks for [Word: phonetic] and wraps it
  const phoneticRegex = /\[([^:\]]+):\s*([^\]]+)\]/g;
  return text.replace(phoneticRegex, (match, word, phonetic) => {
    return `<span class="word-wrapper">${word}<span class="phonetic">${phonetic}</span></span>`;
  });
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

    const phrases = splitIntoPhrases(clean);
    for (const phrase of phrases) {
      result.push({ type: 'audio', text: phrase });
    }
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

    const phrases = splitIntoPhrases(trimmed);
    for (const phrase of phrases) {
      result.push({ type: 'audio', text: phrase });
    }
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

  // Enable buttons only when there's content
  const isEmpty = scriptInput.value.trim().length === 0;
  startBtn.disabled = isEmpty;
  clearBtn.disabled = isEmpty;
});

clearBtn.addEventListener('click', () => {
  scriptInput.value = '';
  scriptInput.dispatchEvent(new Event('input'));
});

startBtn.addEventListener('click', () => {
  launchPrompter();
});

// Also allow Enter in textarea when Ctrl/Cmd held — don't interfere with normal enter
scriptInput.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    if (!startBtn.disabled) launchPrompter();
  }
});

async function launchPrompter() {
  const raw = scriptInput.value;
  const filterBrackets = filterToggle.checked;
  const skipBlanks = blankToggle.checked;

  const parsed = parseScript(raw, filterBrackets, skipBlanks);
  lines = parsed.lines;

  if (lines.length === 0) {
    lines = [{ type: 'audio', text: '(No audio lines found. Check your filter settings.)' }];
  }

  currentIndex = 0;
  isAutoMode   = false;
  stopAuto();
  updateModeUI();

  // Show parse mode badge in top bar
  const badge = document.getElementById('parse-mode-badge');
  if (badge) {
    badge.textContent = parsed.mode === 'section' ? '⚡ Audio/Visual mode' : '◎ Filter mode';
    badge.style.display = 'inline-flex';
  }

  if (micToggle.checked) {
    await startMic();
  }

  // Switch screens
  screenInput.classList.remove('active');
  screenPrompter.classList.add('active');

  // Render the first line
  renderLines(false);
}

// ── Mic Logic ───────────────────────────────────────

async function startMic() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioContext.createAnalyser();
    microphone = audioContext.createMediaStreamSource(micStream);
    microphone.connect(analyser);
    analyser.fftSize = 256;
    audioDataArray = new Uint8Array(analyser.frequencyBinCount);
    isMicListening = true;
    lastSpokeTime = performance.now();
    micStatusBadge.style.display = 'inline-flex';
    micStatusBadge.classList.add('active');
  } catch (e) {
    console.error("Mic access denied or error", e);
    micToggle.checked = false;
  }
}

function stopMic() {
  if (micStream) {
    micStream.getTracks().forEach(t => t.stop());
    micStream = null;
  }
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
  isMicListening = false;
  micStatusBadge.style.display = 'none';
  micStatusBadge.classList.remove('active');
}

// ── Prompter Rendering ──────────────────────────────

function applyLineContent(el, item) {
  el.classList.remove('is-header', 'done-state');

  if (!item || item.text === '') {
    el.innerHTML = '';
    return;
  }

  if (item.type === 'header') {
    el.classList.add('is-header');
    // Escape HTML just in case
    const safe = item.text
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    el.innerHTML = `<span class="cut-label">✂ CUT</span><span class="cut-text">${safe}</span>`;
  } else {
    // Escape standard text, then apply phonetics HTML
    const safe = item.text
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    el.innerHTML = applyPhonetics(safe);
  }
}

function renderLines(animate = true) {
  if (animate) {
    stage.classList.remove('animating');
    void stage.offsetWidth;
    stage.classList.add('animating');
    setTimeout(() => stage.classList.remove('animating'), 350);
  }

  const prev = lines[currentIndex - 1] ?? null;
  const curr = lines[currentIndex] ?? null;
  const next = lines[currentIndex + 1] ?? null;

  applyLineContent(linePrev, prev);
  applyLineContent(lineCurrent, curr);
  applyLineContent(lineNext, next);

  // Done state (only on audio lines at end of script)
  if (currentIndex >= lines.length - 1 && curr?.type === 'audio') {
    lineCurrent.classList.add('done-state');
    lineNext.textContent = '';
  }

  // Update progress
  const total = lines.length;
  const display = currentIndex + 1;
  progressText.textContent = `SYS // ${display}/${total}`;
  progressFill.style.width = `${(display / total) * 100}%`;

  // Disable prev/next buttons at boundaries
  prevBtn.disabled = currentIndex === 0;
  nextBtn.disabled = currentIndex >= lines.length - 1;
}

// ── Navigation ──────────────────────────────────────

function goNext() {
  if (currentIndex < lines.length - 1) {
    currentIndex++;
    renderLines(true);
    if (isAutoMode && currentIndex >= lines.length - 1) {
      stopAuto();
    }
  }
}

function goPrev() {
  if (currentIndex > 0) {
    currentIndex--;
    renderLines(true);
  }
}

function restart() {
  currentIndex = 0;
  renderLines(true);
  if (isAutoMode) {
    stopAuto();
    startAuto();
  }
}

function triggerFlub() {
  document.body.classList.add('flub-flash');
  setTimeout(() => document.body.classList.remove('flub-flash'), 300);
  
  if (currentIndex > 0) {
    currentIndex--;
    renderLines(true);
  }
  
  if (isAutoMode) {
    stopAuto();
    startAuto();
  }
}

prevBtn.addEventListener('click', () => { if (!isAutoMode) goPrev(); });
nextBtn.addEventListener('click', () => {
  if (isAutoMode) {
    // Pressing next in auto mode skips the current line immediately
    skipAutoLine();
  } else {
    goNext();
  }
});
restartBtn.addEventListener('click', restart);

// ── Auto Mode ───────────────────────────────────────

function toggleMode() {
  isAutoMode = !isAutoMode;
  updateModeUI();
  if (isAutoMode) {
    startAuto();
  } else {
    stopAuto();
  }
}

function updateModeUI() {
  if (isAutoMode) {
    modeLabel.textContent = 'Auto';
    modeBtn.classList.add('auto-active');
    modeIconManual.classList.remove('active');
    modeIconAuto.classList.add('active');
    speedControl.classList.add('enabled');
    prevBtn.style.opacity = '0.3';
    prevBtn.style.pointerEvents = 'none';
  } else {
    modeLabel.textContent = 'Manual';
    modeBtn.classList.remove('auto-active');
    modeIconManual.classList.add('active');
    modeIconAuto.classList.remove('active');
    speedControl.classList.remove('enabled');
    prevBtn.style.opacity = '';
    prevBtn.style.pointerEvents = '';
    autoIndicator.classList.remove('visible');
  }
}

function getWordCount(text) {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

function calculateDuration(item, wpm) {
  if (!item) return 2000;
  
  if (item.type === 'header') {
    return 2500; // 2.5s pause for headers
  }

  const words = getWordCount(item.text || '');
  const ms = (words / wpm) * 60000;
  return Math.max(1500, ms); // 1.5s minimum
}

// ── Auto-Scroll Logic ───────────────────────────────

function startAuto() {
  if (currentIndex >= lines.length - 1) return;
  
  isAutoMode = true;
  updateModeUI();
  
  autoProgress = 0;
  autoStartTime = performance.now();
  lastFrameTime = autoStartTime;
  
  // Calculate duration for the STARTING line
  const wpm = parseInt(speedSlider.value, 10);
  autoDuration = calculateDuration(lines[currentIndex], wpm);
  
  autoIndicator.classList.add('visible');
  autoTimerEl.classList.add('visible');
  pacingGuide.classList.add('visible');
  
  autoRAF = requestAnimationFrame(autoLoop);
}

function autoLoop(now) {
  if (!isAutoMode) return;

  const deltaTime = now - lastFrameTime;
  lastFrameTime = now;

  // Auto-pause with Mic
  if (isMicListening && analyser) {
    analyser.getByteFrequencyData(audioDataArray);
    let sum = 0;
    for (let i = 0; i < audioDataArray.length; i++) {
      sum += audioDataArray[i];
    }
    let evaluateVolume = sum / audioDataArray.length;

    // Detect speaking -> threshold 15 / 255
    if (evaluateVolume > 15) {
      lastSpokeTime = now;
      micStatusBadge.classList.add('active');
    } else {
      const silenceDuration = now - lastSpokeTime;
      if (silenceDuration > 1000 && silenceDuration < 5000) {
        micStatusBadge.classList.remove('active');
        // Pause WPM progress
        autoStartTime += deltaTime; 
      } else if (silenceDuration >= 5000) {
        micStatusBadge.classList.remove('active');
        // Skip current line naturally by jumping the timer
        autoStartTime = now - autoDuration;
      }
    }
  }

  const elapsed = now - autoStartTime;
  autoProgress = Math.min(1, elapsed / autoDuration);
  
  // Numeric countdown
  const remaining = Math.max(0, (autoDuration - elapsed) / 1000);
  autoTimerEl.textContent = `[ ${remaining.toFixed(1)}S ]`;

  // Update the ring & pacing fill animation
  const offset = 100 - (autoProgress * 100);
  autoRingFill.style.strokeDashoffset = offset;
  pacingFill.style.transform = `scaleX(${autoProgress})`;

  if (autoProgress >= 1) {
    // Time to advance!
    if (currentIndex < lines.length - 1) {
      goNext();
      
      // Reset for the NEXT line's duration
      autoStartTime = performance.now();
      lastFrameTime = autoStartTime;
      lastSpokeTime = autoStartTime; // Fresh start for next line
      const wpm = parseInt(speedSlider.value, 10);
      autoDuration = calculateDuration(lines[currentIndex], wpm);
      autoProgress = 0;
      
      autoRAF = requestAnimationFrame(autoLoop);
    } else {
      stopAuto();
    }
  } else {
    autoRAF = requestAnimationFrame(autoLoop);
  }
}

function stopAuto() {
  isAutoMode = false;
  if (autoRAF) { cancelAnimationFrame(autoRAF); autoRAF = null; }
  autoIndicator.classList.remove('visible');
  autoTimerEl.classList.remove('visible');
  pacingGuide.classList.remove('visible');
  autoRingFill.style.strokeDashoffset = '100';
  pacingFill.style.transform = 'scaleX(0)';
}

function skipAutoLine() {
  stopAuto();
  goNext();
  if (isAutoMode && currentIndex < lines.length - 1) {
    autoDuration = calculateDuration(lines[currentIndex], parseInt(speedSlider.value, 10));
    autoStartTime = performance.now();
    lastFrameTime = autoStartTime;
    lastSpokeTime = autoStartTime;
    autoRAF = requestAnimationFrame(autoLoop);
  }
}

modeBtn.addEventListener('click', toggleMode);

// Speed slider
speedSlider.addEventListener('input', () => {
  const val = speedSlider.value;
  speedValue.textContent = val;
  
  // If auto is running, the user might want a live update of duration
  if (isAutoMode) {
    const wpm = parseInt(val, 10);
    const newDuration = calculateDuration(lines[currentIndex], wpm);
    
    // Scale elapsed time to the new duration to avoid jumping
    const elapsed = performance.now() - autoStartTime;
    const ratio = elapsed / autoDuration;
    
    autoDuration = newDuration;
    autoStartTime = performance.now() - (ratio * autoDuration);
  }
});

fontSlider.addEventListener('input', () => {
  const val = fontSlider.value;
  fontValue.textContent = val;
  document.documentElement.style.setProperty('--current-font-size', `${val}px`);
});

// ── Back to Input ───────────────────────────────────

function goBackToInput() {
  stopAuto();
  stopMic();
  isAutoMode = false;
  updateModeUI();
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
});

// ── Keyboard Shortcuts ──────────────────────────────

document.addEventListener('keydown', (e) => {
  const onPrompter = screenPrompter.classList.contains('active');
  const onInput    = screenInput.classList.contains('active');

  // ── Input screen shortcuts ──
  if (onInput) {
    // Ctrl+Enter to start
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!startBtn.disabled) launchPrompter();
    }
    return; // don't interfere with typing in textarea
  }

  // ── Prompter screen shortcuts ──
  if (!onPrompter) return;

  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      e.preventDefault();
      if (isAutoMode) skipAutoLine();
      else goNext();
      break;

    case 'ArrowLeft':
    case 'ArrowUp':
      e.preventDefault();
      if (!isAutoMode) goPrev();
      break;

    case 'Backspace':
      e.preventDefault();
      triggerFlub();
      break;

    case ' ':
      e.preventDefault();
      toggleMode();
      break;

    case 'f':
    case 'F':
      if (!e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        toggleFullscreen();
      }
      break;

    case 'r':
    case 'R':
      if (!e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        restart();
      }
      break;

    case 'Escape':
      e.preventDefault();
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        goBackToInput();
      }
      break;
  }
});

// ── Initial State ───────────────────────────────────
// Set default speed display
speedValue.textContent = speedSlider.value;
