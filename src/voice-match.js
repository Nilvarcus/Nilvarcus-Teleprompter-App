/* ═══════════════════════════════════════════════
   NILVARCUS TELEPROMPTER — VOICE MATCH ENGINE
   Pure, dependency-free, DOM-free module shared by
   the renderer (window.VoiceMatch) and Node tests
   (require('../src/voice-match')).

   Responsibilities:
   • Tokenise script lines into display words and
     normalised recognition tokens (numbers, symbols
     and phonetic tags expanded).
   • Track a monotonic word/token cursor driven by
     recognised speech, with lookahead, fuzzy match,
     hold-on-mismatch and skipped-phrase recovery.
   • Model CUT-header dwell + end-of-script clamping.
   ═══════════════════════════════════════════════ */

'use strict';

const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four',
  'five', 'six', 'seven', 'eight', 'nine',
];

// Symbols spoken aloud as words. Punctuation that
// carries no spoken form is simply dropped.
const SYMBOL_WORDS = {
  '&': 'and',
  '+': 'plus',
  '=': 'equals',
  '@': 'at',
  '#': 'number',
  '/': 'slash',
  '\\': 'slash',
  '%': 'percent',
  '\u00d7': 'times',
  '\u00f7': 'divided by',
};

const DEFAULTS = {
  lookahead: 8,        // tokens searched ahead of the cursor for a match
  resyncWindow: 20,    // tokens searched ahead when recovering a skipped phrase
  resyncAfterMs: 2500, // unmatched speech needed before resync is allowed
  resyncRun: 3,        // consecutive matched words required to resync
  headerDwellMs: 1200, // visual dwell on a CUT header
  fuzzMinLength: 5,    // only words this long get a 1-edit fuzzy match
  recentLimit: 16,     // unmatched recognised tokens kept for resync
};

const PHONETIC_RE = /\[([^:\]]+):\s*([^\]]+)\]/g;

/** Lowercase + normalise unicode punctuation/quotes. */
function normalizeWord(raw) {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...');
}

/** Strip a line's phonetic tags, keeping the base words. */
function stripPhoneticTags(text) {
  return String(text || '').replace(PHONETIC_RE, (_m, word) => word);
}

/**
 * Expand one display word into normalised recognition tokens.
 *   "1.1"  → ["one", "point", "one"]
 *   "&"    → ["and"]
 *   "50%"  → ["fifty", "percent"]  (digits are expanded one by one)
 *   "Hello,"→ ["hello"]
 */
function expandWord(rawWord) {
  let text = normalizeWord(stripPhoneticTags(rawWord));
  if (!text) return [];

  // Symbols → spoken words (before punctuation is stripped).
  text = text.replace(/[&+=@#\\\/%\u00d7\u00f7]/g, (sym) => ` ${SYMBOL_WORDS[sym] || ' '} `);

  // Decimal / numeric runs → digit words. "1.1" → "one point one".
  // Thousands separators (1,000) are dropped rather than spoken.
  text = text.replace(/\d+(?:[.,]\d+)*/g, (num) => {
    const isThousands = /^\d{1,3}(?:,\d{3})+$/.test(num);
    const cleaned = isThousands ? num.replace(/,/g, '') : num;
    const parts = cleaned.split(/[.,]/);
    const words = [];
    parts.forEach((part, i) => {
      if (i > 0) words.push('point');
      for (const d of part) {
        const idx = Number(d);
        if (Number.isInteger(idx)) words.push(NUMBER_WORDS[idx]);
      }
    });
    return ` ${words.join(' ')} `;
  });

  // Draft ordinal/hyphen handling is intentionally skipped: split on
  // anything that is not a letter/digit so "well-known" → two tokens.
  const tokens = text
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^'+|'+$/g, ''))
    .filter((t) => t.length > 0);

  return tokens;
}

/** Normalise a recognised word/phrase into a list of tokens. */
function tokenizeRecognized(text) {
  return expandWord(text);
}

/**
 * Split a script line into display words, pulling phonetic
 * pronunciation hints out of `[Word: sound]` tags.
 * @returns {Array<{text:string, phonetic:string|null}>}
 */
function splitDisplayWords(text) {
  const tags = [];
  const withPlaceholders = String(text || '').replace(PHONETIC_RE, (_m, word, sound) => {
    tags.push({ text: word.trim(), phonetic: sound.trim() });
    return `\u0001${tags.length - 1}\u0001`;
  });

  const out = [];
  for (const chunk of withPlaceholders.split(/\s+/)) {
    if (!chunk) continue;
    const tag = /^\u0001(\d+)\u0001([.,;:!?)"'\u2019\u201d]*)$/.exec(chunk);
    if (tag && tags[Number(tag[1])]) {
      out.push({ text: tags[Number(tag[1])].text + tag[2], phonetic: tags[Number(tag[1])].phonetic });
    } else {
      out.push({ text: chunk, phonetic: null });
    }
  }
  return out;
}

/** Classic Levenshtein distance (iterative, O(n*m) memory-light). */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const swap = prev; prev = curr; curr = swap;
  }
  return prev[b.length];
}

/**
 * Do a recognised token and a script token refer to the same word?
 * Exact match, or a single edit for reasonably long words
 * (covers recognition slips like "teleprompter"/"teleprompter's").
 */
function tokensMatch(recognized, scriptToken, options = {}) {
  const minLen = options.fuzzMinLength ?? DEFAULTS.fuzzMinLength;
  if (!recognized || !scriptToken) return false;
  if (recognized === scriptToken) return true;
  if (recognized.length < minLen || scriptToken.length < minLen) return false;
  return levenshtein(recognized, scriptToken) <= 1;
}

/**
 * Build the continuous document model for a parsed script.
 * `lines` uses the app's existing parser output: {type:'audio'|'header', text}.
 */
function buildDoc(lines) {
  const doc = {
    lines:  [],
    words:  [],
    tokens: [],
    totalWords:  0,
    totalTokens: 0,
  };

  (lines || []).forEach((line, lineIndex) => {
    const type = line && line.type === 'header' ? 'header' : 'audio';
    const text = (line && line.text) || '';
    const rec = {
      index: lineIndex,
      type,
      text,
      wordStart:  doc.words.length,
      wordCount:  0,
      tokenStart: doc.tokens.length,
      tokenCount: 0,
    };

    if (type === 'audio' && text) {
      for (const display of splitDisplayWords(text)) {
        const tokens = expandWord(display.text);
        if (!tokens.length) continue;

        const word = {
          index:       doc.words.length,
          lineIndex,
          text:        display.text,
          phonetic:    display.phonetic,
          tokenStart:  doc.tokens.length,
          tokenCount:  tokens.length,
        };
        tokens.forEach((norm) => {
          doc.tokens.push({ norm, wordIndex: word.index, lineIndex });
        });
        doc.words.push(word);
        rec.wordCount++;
      }
    }

    rec.tokenCount = doc.tokens.length - rec.tokenStart;
    doc.lines.push(rec);
  });

  doc.totalWords  = doc.words.length;
  doc.totalTokens = doc.tokens.length;
  return doc;
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/**
 * Create a cursor engine over a built document.
 * All time-sensitive behaviour takes `now` (ms) from the caller so
 * behaviour is deterministic and testable.
 */
function createSyncEngine(doc, options = {}) {
  const opts = { ...DEFAULTS, ...options };

  const state = {
    cursor: 0,             // index of the next script token to match
    targetLine: 0,         // line that owns `cursor`
    activeLine: 0,         // line currently "on screen" (may lag on CUT dwell)
    forcedLine: null,      // explicit display line (auto mode CUT banners)
    dwellQueue: [],        // header line indices waiting to be displayed
    dwellUntil: 0,         // timestamp the current dwell ends
    unmatchedSince: null,  // first unmatched recognised token timestamp
    recent: [],            // unmatched recognised tokens (for resync)
    lastResynced: false,
  };

  const lastLineIndex = doc.lines.length ? doc.lines.length - 1 : 0;

  function lineOfToken(tokenIndex) {
    if (!doc.totalTokens) return 0;
    const t = doc.tokens[clamp(tokenIndex, 0, doc.totalTokens - 1)];
    return t ? t.lineIndex : lastLineIndex;
  }

  function wordOfCursor() {
    if (state.cursor >= doc.totalTokens) return doc.totalWords;
    const t = doc.tokens[state.cursor];
    return t ? t.wordIndex : doc.totalWords;
  }

  /**
   * Advance the visual line towards the cursor. Any CUT headers between
   * the previous active line and the new target line get a dwell slot.
   * @param {boolean} instant skip dwell (manual navigation / flub)
   */
  function retarget(instant) {
    const nextLine = state.cursor >= doc.totalTokens ? lastLineIndex : lineOfToken(state.cursor);

    // Manual navigation / flub: snap straight to the target line.
    if (instant === true) {
      state.targetLine = nextLine;
      state.activeLine = nextLine;
      state.dwellQueue = [];
      state.dwellUntil = 0;
      return;
    }

    // Same line as before — keep any in-flight CUT dwell running.
    if (nextLine === state.targetLine) return;

    const from = Math.min(state.targetLine, nextLine);
    state.targetLine = nextLine;
    state.dwellQueue = [];
    state.dwellUntil = 0;

    // Collect headers the cursor crosses on its way to nextLine.
    const headers = [];
    for (let i = from; i < nextLine; i++) {
      const line = doc.lines[i];
      if (line && line.type === 'header' && i >= state.activeLine) headers.push(i);
    }

    if (headers.length) {
      state.dwellQueue = headers;
      state.activeLine = headers[0];
      state.dwellUntil = 0; // first tick() arms the timer
    } else {
      state.activeLine = nextLine;
    }
  }

  function setCursorRaw(next, now, instant) {
    const clamped = clamp(next, 0, doc.totalTokens);
    const changed = clamped !== state.cursor;
    state.forcedLine = null;
    state.cursor = clamped;
    retarget(instant === true);
    if (state.dwellQueue.length && state.dwellUntil === 0) {
      state.dwellUntil = (typeof now === 'number' ? now : 0) + opts.headerDwellMs;
    }
    return changed;
  }

  function clearUnmatched() {
    state.unmatchedSince = null;
    state.recent = [];
  }

  /** Find a match for one recognised token within the lookahead window. */
  function findMatch(norm) {
    const end = Math.min(doc.totalTokens, state.cursor + opts.lookahead);
    for (let i = state.cursor; i < end; i++) {
      if (doc.tokens[i].norm === norm) return i;
    }
    for (let i = state.cursor; i < end; i++) {
      if (tokensMatch(norm, doc.tokens[i].norm, opts)) return i;
    }
    return -1;
  }

  /** Longest suffix run of unmatched tokens that lines up with the script ahead. */
  function findResync() {
    const recent = state.recent;
    if (recent.length < opts.resyncRun) return -1;

    const maxRun = Math.min(recent.length, 10);
    for (let runLen = maxRun; runLen >= opts.resyncRun; runLen--) {
      const run = recent.slice(recent.length - runLen).map((r) => r.norm);
      const lastStart = Math.min(doc.totalTokens - runLen, state.cursor + opts.resyncWindow);
      for (let pos = state.cursor; pos <= lastStart; pos++) {
        let ok = true;
        for (let k = 0; k < runLen; k++) {
          if (!tokensMatch(run[k], doc.tokens[pos + k].norm, opts)) { ok = false; break; }
        }
        if (ok) return pos + runLen;
      }
    }
    return -1;
  }

  // Initial display state: an opening CUT banner introduces the script and
  // gets the standard dwell before the first spoken line takes over.
  if (doc.lines.length) {
    state.targetLine = lineOfToken(0);
    if (doc.lines[0] && doc.lines[0].type === 'header' && state.targetLine > 0) {
      state.activeLine = 0;
      state.dwellQueue = [0];
      state.dwellUntil = 0; // armed by the first tick()
    } else {
      state.activeLine = state.targetLine;
    }
  }

  return {
    doc,
    options: opts,

    /** Current cursor (next token to match). */
    get cursor() { return state.cursor; },

    /** Reset to a position, bypassing CUT dwell. */
    reset(now = 0) {
      state.cursor = 0;
      state.targetLine = 0;
      state.activeLine = 0;
      state.forcedLine = null;
      state.dwellQueue = [];
      state.dwellUntil = 0;
      clearUnmatched();
      state.lastResynced = false;
      return setCursorRaw(0, now, true);
    },

    /** Absolute cursor move used by auto (WPM) timing. */
    setCursor(tokenIndex, now = 0, instant = true) {
      clearUnmatched();
      state.lastResynced = false;
      state.forcedLine = null;
      return setCursorRaw(tokenIndex, now, instant);
    },

    /**
     * Manual navigation: move the cursor to the first token of the
     * previous/next *audio* line. Headers are stepped over.
     */
    moveLine(delta, now = 0) {
      const lines = doc.lines;
      if (!lines.length) return false;

      const from = state.targetLine;
      let idx = from + (delta > 0 ? 1 : -1);
      while (idx >= 0 && idx < lines.length && lines[idx].type === 'header') {
        idx += delta > 0 ? 1 : -1;
      }
      if (idx < 0) idx = 0;
      if (idx >= lines.length) idx = lines.length - 1;
      if (idx === from) return false;

      clearUnmatched();
      state.lastResynced = false;
      return setCursorRaw(lines[idx].tokenStart, now, true);
    },

    /** Jump the cursor to the start of a specific line. */
    goToLine(lineIndex, now = 0, instant = true) {
      const line = doc.lines[clamp(lineIndex, 0, lastLineIndex)];
      if (!line) return false;
      clearUnmatched();
      state.lastResynced = false;
      setCursorRaw(line.tokenStart, now, instant);
      return true;
    },

    /**
     * Show a specific line without moving the word cursor. Used by the WPM
     * engine so CUT banners get their own pause while the cursor stays on
     * the next spoken word.
     */
    focusLine(lineIndex, instant = true) {
      const idx = clamp(lineIndex, 0, lastLineIndex);
      state.forcedLine = idx;
      state.targetLine = idx;
      state.activeLine = idx;
      state.dwellQueue = [];
      state.dwellUntil = 0;
      return idx;
    },

    /**
     * Feed recognised speech. `text` is the (incremental) recognised
     * phrase, `now` the arrival timestamp in ms.
     * @returns {{advanced:boolean, resynced:boolean, cursor:number, matched:number}}
     */
    feed(text, now = 0) {
      const tokens = tokenizeRecognized(text);
      let advanced = false;
      let resynced = false;
      let matched = 0;

      for (const norm of tokens) {
        if (!norm) continue;

        if (state.cursor >= doc.totalTokens) break;

        const hit = findMatch(norm);
        if (hit >= 0) {
          matched++;
          advanced = true;
          setCursorRaw(hit + 1, now, false);
          clearUnmatched();
          continue;
        }

        // No match: hold the cursor, but remember the speech for resync.
        if (state.unmatchedSince === null) state.unmatchedSince = now;
        state.recent.push({ norm, at: now });
        if (state.recent.length > opts.recentLimit) state.recent.shift();

        if (now - state.unmatchedSince >= opts.resyncAfterMs) {
          const target = findResync();
          if (target >= 0) {
            setCursorRaw(target, now, false);
            advanced = true;
            resynced = true;
            state.lastResynced = true;
            clearUnmatched();
          }
        }
      }

      return { advanced, resynced, cursor: state.cursor, matched };
    },

    /**
     * Progress the header dwell queue.
     * @returns {boolean} true if the visible line changed
     */
    tick(now = 0) {
      let changed = false;

      // Arm an opening CUT dwell lazily (the engine has no clock of its own).
      if (state.dwellQueue.length && state.dwellUntil === 0) {
        state.dwellUntil = now + opts.headerDwellMs;
      }

      while (state.dwellQueue.length && now >= state.dwellUntil) {
        state.dwellQueue.shift();
        const next = state.dwellQueue.length ? state.dwellQueue[0] : state.targetLine;
        if (next !== state.activeLine) {
          state.activeLine = next;
          changed = true;
        }
        state.dwellUntil = state.dwellQueue.length ? now + opts.headerDwellMs : 0;
      }

      return changed;
    },

    /** Snapshot used by the renderer. */
    state(now = 0) {
      const done = doc.totalTokens > 0 && state.cursor >= doc.totalTokens;
      const forced = state.forcedLine;
      const lineIndex = forced !== null
        ? forced
        : (state.cursor >= doc.totalTokens ? lastLineIndex : lineOfToken(state.cursor));
      const wordIndex = wordOfCursor();
      const line = doc.lines[lineIndex];
      const activeIndex = forced !== null ? forced : state.activeLine;
      const activeLine = doc.lines[activeIndex] || line;

      return {
        cursor: state.cursor,
        done,
        targetLine: lineIndex,
        activeLine: activeIndex,
        activeLineType: activeLine ? activeLine.type : 'audio',
        dwelling: activeIndex !== lineIndex,
        forced: forced !== null,
        lineIndex,
        wordIndex,
        wordInLine: line ? wordIndex - line.wordStart : 0,
        lineWords: line ? line.wordCount : 0,
        lastResynced: state.lastResynced,
      };
    },
  };
}

const api = {
  DEFAULTS,
  NUMBER_WORDS,
  SYMBOL_WORDS,
  normalizeWord,
  stripPhoneticTags,
  expandWord,
  tokenizeRecognized,
  splitDisplayWords,
  levenshtein,
  tokensMatch,
  buildDoc,
  createSyncEngine,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.VoiceMatch = api;