import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createStore, Conflict, normalizeState } from '../lib/state.mjs';
import { buildProjects, pathKey } from '../lib/projects.mjs';
import { dayKey, plain, typedPart, closingQuestion, isInjected } from '../lib/text.mjs';
import { initialZone, dropIndex, cell } from '../web/layout.mjs';

function temp(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'board-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('preserve earlier boards and reject stale writes while keeping a backup', t => {
  const dir = temp(t);
  const store = createStore(dir);
  fs.writeFileSync(path.join(dir, 'board.json'), JSON.stringify({ rev: 5, names: { a: 'alpha' } }));
  const old = store.read();
  assert.deepEqual(old.place, {});
  assert.equal(store.save({ ...old, note: { a: '你好 🌱' } }), 6);
  assert.throws(() => store.save(old), Conflict);
  assert.equal(store.read().note.a, '你好 🌱');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'board.backup.json'))).rev, 5);
});

test('two stores cannot enter the same write at once', t => {
  const dir = temp(t);
  const store = createStore(dir);
  fs.mkdirSync(path.join(dir, 'board.json.lock'));
  assert.throws(() => store.save(store.read()), Conflict);
  assert.equal(store.read().rev, 0);
});

test('state has separate defaults and drops unknown fields', () => {
  const a = normalizeState({ unknown: 'drop' });
  a.place.one = 1;
  assert.equal(a.unknown, undefined);
  assert.deepEqual(normalizeState().place, {});
  for (const invalid of [{ rev: -1 }, { rev: '2' }, { place: [] }, null]) {
    assert.throws(() => normalizeState(invalid), TypeError);
  }
});

test('first placement respects both age boundaries', () => {
  assert.deepEqual([0, 14, 14.1, 60, 61].map(initialZone), ['soon', 'soon', 'parked', 'parked', null]);
});

test('dragging wraps rows, clamps edges and supports append', () => {
  assert.deepEqual(cell('soon', 5), { x: 284, y: 252 });
  assert.equal(dropIndex('soon', 284, 252, 7), 5);
  assert.equal(dropIndex('now', -500, -1000, 2), 0);
  assert.equal(dropIndex('now', 8000, 500, 2), 2);
  assert.equal(dropIndex('parked', undefined, undefined, 4), 4);
});

test('strip injected messages, markup and code from previews', () => {
  assert.equal(plain('<system-reminder>ignore</system-reminder> **Ready**'), 'Ready');
  assert.equal(typedPart('Context\n## My request for Codex:\nRun it'), 'Run it');
  assert.equal(typedPart('<send_user_message_question_reply>[{"answer":"yes"}]</send_user_message_question_reply>'), 'yes');
  assert.equal(isInjected('<context>'), true);
  assert.equal(isInjected('<pasted_content>user text'), false);
  assert.equal(closingQuestion('Ready. Should we proceed?'), 'Should we proceed?');
  assert.equal(closingQuestion('Done.'), null);
});

test('group nested folders and worktrees without merging prefix siblings', t => {
  const dir = temp(t);
  const now = Date.now();
  const paths = ['atlas', 'atlas/docs', 'atlas-v2', '.codex/worktrees/task/atlas', 'atlas/.claude/worktrees/day'];
  const threads = paths.map((rel, i) => ({
    id: String(i), dir: path.join(dir, rel), src: 'Codex', title: 'Example', last: now - i,
    saidDays: { [dayKey(now)]: 1 }, ask: i === 0 ? 'Review progress?' : null,
  }));
  for (const thread of threads) fs.mkdirSync(thread.dir, { recursive: true });
  const results = buildProjects(threads, {}, now);
  assert.equal(results.length, 2);
  assert.equal(results[0].root, path.join(dir, 'atlas'));
  assert.equal(results[0].week, 4);
  assert.equal(results[0].asks.length, 1);
  const merged = buildProjects(threads, { [results[1].key]: results[0].key }, now);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].week, 5);
});

test('path matching respects case on Linux', () => {
  assert.equal(pathKey('A') === pathKey('a'), process.platform === 'win32');
});
