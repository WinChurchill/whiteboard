import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyBrief, withUpdates } from '../lib/daily.mjs';
import { normalizeState } from '../lib/state.mjs';
import { setupRequest } from '../web/setup.mjs';

function sample() {
  const state = normalizeState({ rev: 4, place: { p: { zone: 'now' } }, note: { p: 'private' } });
  const projects = [{ key: 'p', name: 'Example', status: 'Tests ready', last: 12, said: 'private' }];
  return { projects, state, sources: [{ name: 'DSH', ok: false }] };
}

test('only the minimal name and status fields leave the local context', () => {
  const board = sample();
  const brief = dailyBrief(board, 'app');
  assert.deepEqual(brief.unavailable, ['DSH']);
  assert.deepEqual(Object.keys(brief.cards[0]), ['id', 'name', 'status']);
  assert.equal(JSON.stringify(brief).includes('private'), false);
  assert.equal(brief.cards[0].id, dailyBrief(board, 'app').cards[0].id);
});

for (const [name, patch] of Object.entries({
  hidden: { hide: { p: true } },
  parked: { place: { p: { zone: 'parked' } } },
  manual: { now: { p: { by: 'you', text: 'Do not replace' } } },
  unchanged: { now: { p: { was: 'Tests ready' } } },
})) {
  test('skip ' + name + ' cards', () => {
    const board = sample();
    Object.assign(board.state, patch);
    assert.deepEqual(dailyBrief(board, 'app').cards, []);
  });
}

test('an update is idempotent and protects local notes', () => {
  const board = sample();
  const [{ id }] = dailyBrief(board, 'app').cards;
  const state = withUpdates(board, 'app', { rev: 4, updates: [{ id, text: ' Ready ' }] }, 100);
  assert.deepEqual(state.now.p, { at: 100, by: 'agent', text: 'Ready', was: 'Tests ready' });
  assert.equal(state.note.p, 'private');
  assert.deepEqual(dailyBrief({ ...board, state }, 'app').cards, []);
});

test('invalid second rows, duplicates, stale revisions and changed inputs fail atomically', () => {
  const board = sample();
  const [{ id }] = dailyBrief(board, 'app').cards;
  const good = { id, text: 'Ready' };
  const apply = (updates, rev = 4) => withUpdates(board, 'app', { updates, rev });
  for (const row of [good, null, { id: 'unknown', text: 'bad' }]) {
    assert.throws(() => apply([good, row]));
  }
  for (const text of ['', ' ', 'a\nb', 'a'.repeat(231)]) assert.throws(() => apply([{ id, text }]));
  assert.throws(() => apply([good], 3));
  board.projects[0].status = 'Different';
  assert.throws(() => apply([good]));
  assert.deepEqual(board.state.now, {});
});

test('setup uses the installed runtime for both scheduled commands', () => {
  for (const runtime of ['node', './runtime/node.exe', './runtime/node']) {
    const request = setupRequest('A test folder', '08:31', runtime);
    assert.ok(request.includes(runtime + ' board.mjs --daily'));
    assert.ok(request.includes(runtime + ' board.mjs --apply-daily'));
    assert.ok(request.includes('08:31'));
  }
});
