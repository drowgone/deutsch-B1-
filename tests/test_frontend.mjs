import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function loadWordGloss() {
  const source = readFileSync(new URL('../assets/word-gloss.js', import.meta.url), 'utf8');
  const words = [
    { id: 'w1', art: 'das', de: 'Haus', plural: 'die Häuser', uz: 'uy' },
    { id: 'w2', art: 'verb', de: 'abbiegen', plural: 'biegt ab', uz: 'burilmoq' },
    { id: 'w3', art: 'verb', de: 'gehen', plural: 'geht, ging, ist gegangen', uz: 'bormoq' },
    { id: 'w4', art: 'phrase', de: 'zu Hause', uz: 'uyda' },
  ];
  const context = {
    getAllWords: () => words,
    getAllReadingTexts: () => [],
    fullGermanWord: w => (/^(der|die|das)$/.test(w.art) ? `${w.art} ${w.de}` : w.de),
  };
  vm.runInNewContext(`${source}\nthis.__exported = wordGloss;`, context);
  return context.__exported;
}

function loadPlatformHelpers() {
  const source = readFileSync(new URL('../assets/platforma.js', import.meta.url), 'utf8');
  const slice = (startMarker, endMarker) => {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `Missing slice ${startMarker}..${endMarker}`);
    return source.slice(start, end);
  };
  const snippet = [
    'const todayStr = "2026-12-04";',
    'const getLocalTodayStr = () => "2026-12-04";',
    'const themeLabels = { system: "Tizim", light: "Kunduzgi", dark: "Tungi" };',
    'const wordTypeNames = { der: "der", die: "die", das: "das", verb: "verb", phrase: "phrase", other: "other" };',
    'const wordFormLabels = { plural: ["Ko‘plik"], genitive: ["Genitiv"], present: ["Präsens"], past: ["Präteritum"], perfect: ["Perfekt"] };',
    'const cardDifficulties = { oson: "Oson", "o\'rta": "O‘rta", qiyin: "Qiyin" };',
    'const lesson13ImportFragments = new Set();',
    'const getAllLessons = () => [{ id: 12 }];',
    'const avatarSettings = value => value || { walk: true };',
    slice('function getDefaultState()', 'let state = getDefaultState();'),
    slice('function validateBackupState(raw)', 'function computeGradeMeta(pct)'),
    slice('function lessonText(value)', '// =========================================================================\n    // 6. HELPERS'),
    slice('function esc(str)', 'const wordTypeSelect ='),
    slice('function wordLearningFields(word)', 'function wordDifficulty(word)'),
    'this.__exported = { esc, lessonItemId, normalizeLessonVideo, normalizeLessonObj, validateBackupState };',
  ].join('\n');
  const context = { URL };
  vm.runInNewContext(snippet, context);
  return context.__exported;
}

test('wordGloss indexes phrases, inflections, and split separable verbs', () => {
  const gloss = loadWordGloss();
  const phrase = gloss.context('Wir bleiben zu Hause.', 14);
  assert.equal(phrase.hit.lemma, 'zu Hause');
  assert.equal(phrase.hit.uz, 'uyda');

  const split = gloss.context('Ich biege rechts ab.', 5);
  assert.equal(split.hit.lemma, 'abbiegen');
  assert.equal(split.hit.uz, 'burilmoq');

  const past = gloss.find('ging');
  assert.equal(past.lemma, 'gehen');
});

test('esc escapes HTML metacharacters including apostrophes', () => {
  const { esc } = loadPlatformHelpers();
  assert.equal(
    esc(`<img src='x' onerror="alert(1)">&`),
    '&lt;img src=&#39;x&#39; onerror=&quot;alert(1)&quot;&gt;&amp;'
  );
});

test('normalizeLessonVideo only accepts clean YouTube URLs', () => {
  const { normalizeLessonVideo } = loadPlatformHelpers();
  assert.equal(normalizeLessonVideo({ url: 'javascript:alert(1)' }), null);
  assert.equal(normalizeLessonVideo({ url: 'https://evil.example/watch?v=dQw4w9WgXcQ' }), null);
  assert.deepEqual(normalizeLessonVideo({ url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Test' }), {
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Test',
    channel: '',
    description: '',
  });
});

test('validateBackupState sanitizes malicious IDs and drops invalid structures', () => {
  const { validateBackupState } = loadPlatformHelpers();
  const restored = validateBackupState({
    activeTab: 'lessons',
    completedLessons: [1, '2', -5, 'bad'],
    masteredWords: ['w1', '<script>alert(1)</script>'],
    customLessons: [
      {
        id: 20,
        title: 'Test',
        video: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        words: [{ id: '" onclick="alert(1)', art: 'das', de: 'Haus', uz: 'uy' }],
        exercises: [{ id: 'bad<id>', type: 'choice', prompt: 'P', options: ['a', 'b'], answers: ['a'] }],
      },
    ],
    wordAnnotations: {
      w1: { uz: 'uy', textForms: [{ de: 'Häusern', uz: 'uylarda' }] },
      '<bad>': { uz: 'x' },
    },
  });

  assert.deepEqual(restored.completedLessons, [1, 2]);
  assert.deepEqual(restored.masteredWords, ['w1']);
  assert.match(restored.customLessons[0].words[0].id, /^w20_1_/);
  assert.equal(restored.customLessons[0].exercises[0].id, 'l20_e1');
  assert.deepEqual(Object.keys(restored.wordAnnotations), ['w1']);

  assert.equal(
    validateBackupState({
      activeTab: 'lessons',
      customLessons: [{ id: 21, video: { url: 'javascript:alert(1)' } }],
    }),
    null
  );
});
