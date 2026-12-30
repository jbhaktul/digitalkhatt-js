// Verify the committed Madina V4 corpus, layout, and dk-text runtime assets.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const directory = new URL('../src/app/services/madina/', import.meta.url);
const readJson = async url => JSON.parse(await readFile(url, 'utf8'));

const corpus = await readJson(new URL('corpus.json', directory));
const { id, structureFingerprint, words, titles, basmalas } = corpus;
assert.match(structureFingerprint, /^[0-9a-f]{64}$/);
const digest = createHash('sha256').update(JSON.stringify([{ titles, basmalas }, words])).digest('hex');
assert.equal(digest, id, 'madina corpus has changed');
assert.equal(titles.length, 114);
assert.equal(basmalas.length, 114);
assert.equal(words.filter(word => word.includes('۝')).length, 6236);

const runtime = await readJson(new URL('../../../packages/text-component/assets/runtime.json', import.meta.url));
const layout = await readJson(new URL('v4.json', directory));
assert.equal(layout.id, 'qpc_v4_layout');
assert.equal(layout.corpus, id, 'Layout references another corpus');
assert.equal(layout.structureFingerprint, structureFingerprint, 'Layout uses different word identities');
assert.match(layout.fontFingerprint, /^[0-9a-f]{64}$/);
assert.equal(layout.fontFingerprint, runtime.fonts.madina.fingerprint,
  'Madina sources differ between the layout and dk-text runtime.');
assert.equal(layout.pages.length, 604);

const g = layout.geometry;
const full = g.pageWidth - g.leftMargin - g.rightMargin;
assert(full > 0 && g.lineSpacing > 0 && g.topSpace >= 0);
let nextWord = 1, surah = 0, lines = 0;
let needBasmala = false;
for (const page of layout.pages) {
  assert(page.length);
  let baseline = g.topSpace;
  for (const row of page) {
    assert(Array.isArray(row) && row.length >= 2 && row.length <= 5);
    const [start, end, width = 0, gap = 0, delta = 0] = row;
    lines++;
    assert.equal(delta, 0);
    baseline += gap;
    assert(Number.isInteger(width) && width >= 0 && width <= full, 'Invalid width at row ' + lines);
    assert(Number.isInteger(gap) && gap >= 0 && baseline < g.pageHeight, 'Invalid baseline at row ' + lines);
    baseline += g.lineSpacing;
    if (needBasmala) {
      assert.equal(start, 'basmallah');
      assert.equal(end, surah);
      needBasmala = false;
    } else if (start === 'surah_name') {
      assert.equal(end, ++surah);
      needBasmala = surah !== 1 && surah !== 9;
    } else {
      assert.equal(start, nextWord, 'Gap or duplicate word at row ' + lines);
      assert(Number.isInteger(end) && end >= start && end <= words.length);
      nextWord = end + 1;
    }
  }
}
assert.equal(nextWord, words.length + 1);
assert.equal(surah, 114);
assert(!needBasmala);
console.log('Verified layout ' + layout.id + ' with ' + layout.pages.length + ' pages and ' + lines + ' lines.');
