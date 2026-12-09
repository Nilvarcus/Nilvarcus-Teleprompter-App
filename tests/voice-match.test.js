'use strict';

/* Tests for src/voice-match.js — pure cursor/matching engine. */

const test    = require('node:test');
const assert  = require('node:assert/strict');

const vm = require('../src/voice-match');

const audio  = (text) => ({ type: 'audio', text });
const header = (text) => ({ type: 'header', text });

/** Build a doc + engine from plain strings; headers are written as '#TEXT'. */
function engineFrom(lines, options) {
  const parsed = lines.map((l) => (l.startsWith('#') ? header(l.slice(1)) : audio(l)));
  const doc = vm.buildDoc(parsed);
  return { doc, engine: vm.createSyncEngine(doc, options) };
}

/** Feed a whole phrase word by word, advancing time by `step` ms per word. */
function speak(engine, phrase, startTime = 0, step = 200) {
  const words = phrase.split(/\s+/).filter(Boolean);
  let now = startTime;
  let last = null;
  for (const w of words) {
    last = engine.feed(w, now);
    now += step;
  }
  return { result: last, now };
}

// ── Tokenisation / normalisation ────────────────────

test('number expansion: 1.1 → one point one', () => {
  assert.deepEqual(vm.expandWord('1.1'), ['one', 'point', 'one']);
  assert.deepEqual(vm.expandWord('08'), ['zero', 'eight']);
});

test('symbol expansion: & → and, % → percent', () => {
  assert.deepEqual(vm.expandWord('&'), ['and']);
  assert.deepEqual(vm.expandWord('50%'), ['five', 'zero', 'percent']);
  assert.deepEqual(vm.expandWord('+'), ['plus']);
});

test('punctuation and casing are stripped', () => {
  assert.deepEqual(vm.expandWord('Hello,'), ['hello']);
  assert.deepEqual(vm.expandWord('"Quoted!"'), ['quoted']);
  assert.deepEqual(vm.expandWord('—'), []);
});

test('phonetic tags keep the base word and surface the hint', () => {
  assert.equal(vm.stripPhoneticTags('say [Cholmondeley: Chum-lee] now'), 'say Cholmondeley now');

  const doc = vm.buildDoc([audio('say [Cholmondeley: Chum-lee] now')]);
  assert.deepEqual(doc.words.map((w) => w.text), ['say', 'Cholmondeley', 'now']);
  assert.equal(doc.words[1].phonetic, 'Chum-lee');
  assert.deepEqual(doc.tokens.map((t) => t.norm), ['say', 'cholmondeley', 'now']);
});

test('buildDoc splits words and multi-token words correctly', () => {
  const doc = vm.buildDoc([audio('Version 1.1 ships')]);
  assert.equal(doc.totalWords, 3);
  assert.deepEqual(doc.words.map((w) => w.tokenCount), [1, 3, 1]);
  assert.deepEqual(doc.tokens.map((t) => t.norm), ['version', 'one', 'point', 'one', 'ships']);
  assert.deepEqual(doc.tokens.map((t) => t.wordIndex), [0, 1, 1, 1, 2]);
});

// ── Matching behaviour ──────────────────────────────

test('exact match advances the cursor one token at a time', () => {
  const { engine } = engineFrom(['we begin the broadcast today']);
  engine.feed('we', 0);
  assert.equal(engine.cursor, 1);
  engine.feed('begin', 200);
  assert.equal(engine.cursor, 2);
  engine.feed('the broadcast', 400);
  assert.equal(engine.cursor, 4);
});

test('fuzzy match accepts one edit on long words', () => {
  const { engine } = engineFrom(['the teleprompter is ready']);
  engine.feed('the', 0);
  engine.feed('telepromper', 200); // missing "t"
  assert.equal(engine.cursor, 2);
});

test('fuzzy match does not apply to short words', () => {
  const { engine } = engineFrom(['a cat sat on the mat']);
  engine.feed('a', 0);
  engine.feed('cot', 200); // 1 edit, but "cot"/"cat" are < 5 chars
  assert.equal(engine.cursor, 1);
});

test('wrong words hold the cursor', () => {
  const { engine } = engineFrom(['welcome back to the show']);
  engine.feed('welcome', 0);
  assert.equal(engine.cursor, 1);
  engine.feed('elephant', 200);
  engine.feed('helicopter', 400);
  assert.equal(engine.cursor, 1);
  engine.feed('back', 600);
  assert.equal(engine.cursor, 2);
});

test('silence holds the cursor', () => {
  const { engine } = engineFrom(['welcome back to the show']);
  engine.feed('welcome', 0);
  const before = engine.cursor;
  const res = engine.feed('', 5000);
  assert.equal(res.advanced, false);
  assert.equal(engine.cursor, before);
});

test('cursor never drifts backwards', () => {
  const { engine } = engineFrom(['alpha beta gamma delta epsilon zeta']);
  engine.feed('alpha beta gamma', 0);
  const at = engine.cursor;
  engine.feed('alpha', 400);
  engine.feed('beta', 600);
  assert.equal(engine.cursor, at);
  assert.equal(engine.cursor >= at, true);
});

test('lookahead skips up to 8 tokens ahead', () => {
  const { engine } = engineFrom(['one two three four five six seven eight nine ten eleven']);
  engine.feed('one', 0);
  assert.equal(engine.cursor, 1);
  engine.feed('nine', 200); // 8th token ahead (index 8), inside the window
  assert.equal(engine.cursor, 9);
});

test('lookahead does not reach beyond the window', () => {
  const { engine } = engineFrom(['one two three four five six seven eight nine ten eleven twelve']);
  engine.feed('one', 0);
  engine.feed('ten', 200); // index 9 — outside the 8-token window
  assert.equal(engine.cursor, 1);
});

test('skipped phrase resyncs after 2.5s of unmatched speech', () => {
  const { doc, engine } = engineFrom([
    'we open with a short intro about the project and then move on to the main topic of the day',
  ]);
  engine.feed('we', 0);
  const startCursor = engine.cursor;

  // Speaker skips ahead by ~12 words; none of them match near the cursor.
  const skipped = ['meanwhile', 'totally', 'unrelated', 'words', 'spoken', 'out', 'of', 'order'];
  let now = 300;
  for (const w of skipped) { engine.feed(w, now); now += 200; }
  assert.equal(engine.cursor, startCursor, 'holds before the resync window elapses');

  now += 1500; // now > 2.5s since first unmatched token
  const tail = ['main', 'topic', 'of']; // three consecutive script words further ahead
  let res = null;
  for (const w of tail) { res = engine.feed(w, now); now += 200; }
  assert.equal(res.resynced, true);

  const expected = doc.tokens.findIndex((t) => t.norm === 'main') + 3;
  assert.equal(engine.cursor, expected);
});

test('resync never jumps further than 20 tokens', () => {
  const words = [];
  for (let i = 0; i < 60; i++) words.push(`word${i}` === 'word' ? 'x' : 'alpha');
  // Use distinguishable-but-normalisable tokens.
  const script = [];
  for (let i = 0; i < 60; i++) script.push(`token${i}`);
  // expandWord("token3") → ["token", "three"] — messy; use plain letters instead.
  const plain = 'abcdefghijklmnopqrstuvwxyz'.split('');
  const line = plain.join(' ') + ' ' + plain.join(' ');
  const { engine } = engineFrom([line]);
  engine.feed('a', 0);
  const start = engine.cursor;
  engine.feed('zebra', 300);
  engine.feed('yak', 600);
  engine.feed('xylophone', 900);
  const res = engine.feed('w', 3200);
  if (res.resynced) {
    assert.equal(engine.cursor - start <= 20 + 1, true, 'resync stays inside the 20-token window');
  }
});

test('end of script clamps and reports done', () => {
  const { engine } = engineFrom(['last line here']);
  engine.feed('last line here', 0);
  assert.equal(engine.cursor, 3);
  assert.equal(engine.state().done, true);
  engine.feed('more words', 400);
  assert.equal(engine.cursor, 3);
  assert.equal(engine.state().wordIndex, 3);
});

test('multi-token words advance the word cursor only after all tokens', () => {
  const { engine } = engineFrom(['version 1.1 ships']);
  engine.feed('version', 0);
  assert.equal(engine.state().wordIndex, 1);
  engine.feed('one point', 200);
  assert.equal(engine.state().wordIndex, 1, 'still on 1.1');
  engine.feed('one', 400);
  assert.equal(engine.state().wordIndex, 2, 'now on ships');
});

// ── CUT headers ─────────────────────────────────────

test('headers auto-pass after a dwell', () => {
  const { engine } = engineFrom(['first line', '#CUT ONE', 'second line']);
  engine.feed('first', 0);
  assert.equal(engine.state().activeLine, 0);

  engine.feed('line', 200);
  assert.equal(engine.state().activeLine, 1, 'CUT header becomes visible');
  assert.equal(engine.state().dwelling, true);

  engine.tick(1000);
  assert.equal(engine.state().activeLine, 1, 'still dwelling before 1.2s');

  engine.tick(1500);
  assert.equal(engine.state().activeLine, 2, 'dwell elapsed, audio line active');
  assert.equal(engine.state().dwelling, false);
});

test('manual navigation steps over headers without dwelling', () => {
  const { engine } = engineFrom(['first line', '#CUT ONE', 'second line']);
  engine.moveLine(1, 0);
  assert.equal(engine.state().activeLine, 2);
  assert.equal(engine.state().lineIndex, 2);
  engine.moveLine(-1, 100);
  assert.equal(engine.state().lineIndex, 0);
});

test('manual navigation clamps at script boundaries', () => {
  const { engine } = engineFrom(['only line']);
  assert.equal(engine.moveLine(-1, 0), false);
  assert.equal(engine.cursor, 0);
  assert.equal(engine.moveLine(1, 0), false);
  assert.equal(engine.cursor, 0);
});

test('flub-style reposition snaps immediately', () => {
  const { engine } = engineFrom(['first line', '#CUT ONE', 'second line', 'third line']);
  engine.goToLine(3, 0, true);
  assert.equal(engine.state().lineIndex, 3);
  engine.goToLine(0, 0, true);
  assert.equal(engine.state().wordIndex, 0);
  assert.equal(engine.cursor, 0);
});

test('opening CUT header introduces the script, then the first line takes over', () => {
  const { engine } = engineFrom(['#COLD OPEN', 'first spoken line']);

  const initial = engine.state(0);
  assert.equal(initial.activeLine, 0);
  assert.equal(initial.activeLineType, 'header', 'banner is on screen first');

  engine.tick(0);      // arms the dwell
  engine.tick(1000);
  assert.equal(engine.state(1000).activeLine, 0, 'still inside the 1.2s dwell');

  engine.tick(1500);
  assert.equal(engine.state(1500).activeLine, 1, 'first spoken line is active');
  assert.equal(engine.state(1500).wordIndex, 0);
});

test('focusLine parks the view on a header without moving the cursor', () => {
  const { engine } = engineFrom(['first line', '#CUT TWO', 'second line']);
  engine.feed('first', 0);
  engine.feed('line', 200);

  engine.focusLine(1);
  const st = engine.state(200);
  assert.equal(st.activeLine, 1);
  assert.equal(st.activeLineType, 'header');
  assert.equal(st.wordIndex, 2, 'word cursor is untouched');
  assert.equal(st.forced, true);

  engine.setCursor(2, 200, true);
  assert.equal(engine.state(200).forced, false, 'cursor moves clear the focus');
});

// ── Auto (WPM) cursor driving ───────────────────────

test('setCursor drives the cursor and dims by word', () => {
  const { doc, engine } = engineFrom(['alpha beta gamma delta']);
  engine.setCursor(2, 0, true);
  assert.equal(engine.state().wordIndex, 2);
  assert.equal(engine.state().wordInLine, 2);
  assert.equal(doc.words[2].text, 'gamma');
});

test('doc line ranges line up', () => {
  const { doc } = engineFrom(['alpha beta', '#CUT', 'gamma delta epsilon']);
  assert.equal(doc.lines[0].wordStart, 0);
  assert.equal(doc.lines[0].wordCount, 2);
  assert.equal(doc.lines[1].wordCount, 0);
  assert.equal(doc.lines[2].wordStart, 2);
  assert.equal(doc.lines[2].wordCount, 3);
  assert.equal(doc.totalWords, 5);
});

test('a recitation advances exactly through the script', () => {
  const { doc, engine } = engineFrom([
    'Ladies and gentlemen welcome to the Nilvarcus show',
    '#CUT TWO',
    'Today we are testing voice sync on version 1.1 together',
  ]);
  let now = 0;
  for (const word of doc.tokens.map((t) => t.norm)) {
    engine.feed(word, now);
    now += 180;
  }
  assert.equal(engine.cursor, doc.totalTokens);
  assert.equal(engine.state().done, true);
  assert.equal(engine.state().wordIndex, doc.totalWords);
});