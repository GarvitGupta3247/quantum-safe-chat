// Keeps the "How it works" explainer honest: every scene and algorithm names the code that backs
// it, and this test fails if any of that evidence is no longer in the repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALGORITHMS, LEDGER, SCENES, STATUS } from '../../src/site/journey-content.js';
import { SHOTS } from '../../src/site/journey-story.js';

const read = (() => {
  const cache = new Map();
  return (file) => {
    if (!cache.has(file)) cache.set(file, readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
    return cache.get(file);
  };
})();

function checkEvidence(owner, evidence) {
  assert.ok(Array.isArray(evidence) && evidence.length > 0, `${owner}: has evidence`);
  for (const { file, has } of evidence) {
    assert.ok(read(file).includes(has), `${owner}: "${has}" is still in ${file}`);
  }
}

test('every algorithm in the explainer is backed by code that is still there', () => {
  for (const algo of ALGORITHMS) checkEvidence(`algorithm ${algo.id}`, algo.evidence);
});

test('every scene is backed by code that is still there', () => {
  for (const scene of SCENES) checkEvidence(`scene ${scene.id}`, scene.evidence);
});

test('scenes only reference real algorithms and real status tags', () => {
  const ids = new Set(ALGORITHMS.map((a) => a.id));
  const used = new Set();
  for (const scene of SCENES) {
    for (const id of scene.algos) { assert.ok(ids.has(id), `${scene.id} uses known algorithm ${id}`); used.add(id); }
    for (const [tag] of scene.status) assert.ok(STATUS[tag], `${scene.id} uses known status ${tag}`);
    assert.ok(scene.status.some(([tag]) => tag === 'implemented'), `${scene.id} states what is implemented`);
  }
  for (const id of ids) assert.ok(used.has(id), `algorithm ${id} appears in at least one scene`);
  assert.ok(LEDGER.implemented.length && LEDGER.conceptual.length && LEDGER.unverified.length);
});

test('every plain-language shot of the film rests on a checked scene', () => {
  const scenes = new Set(SCENES.map((s) => s.id));
  const backed = new Set();
  for (const shot of SHOTS) {
    for (const id of shot.backs ?? []) { assert.ok(scenes.has(id), `${shot.id} backs onto known scene ${id}`); backed.add(id); }
    assert.ok(shot.chip.split(' ').length <= 7, `${shot.id}: caption stays short`);
  }
  for (const id of ['compose', 'handshake', 'ratchet', 'seal', 'relay', 'open']) assert.ok(backed.has(id), `the film covers ${id}`);
});

test('the explainer never overclaims', () => {
  // Disclaimers that negate a word ("…, not unbreakable") are fine; claims are not.
  const text = JSON.stringify({ ALGORITHMS, SCENES, LEDGER, SHOTS }).toLowerCase().replaceAll('not unbreakable', '');
  for (const banned of ['unbreakable', 'unhackable', 'military-grade', 'guaranteed', '100% secure', 'fully quantum-safe', 'quantum-proof']) {
    assert.ok(!text.includes(banned), `does not claim "${banned}"`);
  }
});
