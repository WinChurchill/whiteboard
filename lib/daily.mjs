import { createHash } from 'node:crypto';
import { pathKey } from './projects.mjs';

export const NOW_CHARS = 230;

// Bind each update to a specific card and status without exposing its filesystem key.
function candidates({ state, projects }, folder) {
  const eligible = new Map();
  for (const p of projects) {
    const old = state.now[p.key];
    if (state.hide[p.key] || state.place[p.key]?.zone !== 'now' || old?.by === 'you') continue;
    if (p.key === 'dir:' + pathKey(folder) || !p.status?.trim()) continue;
    if (old && old.was === p.status) continue;
    const name = state.names[p.key] || p.name;
    const id = createHash('sha256').update(JSON.stringify([p.key, name, p.status, p.last, state.rev])).digest('hex').slice(0, 16);
    eligible.set(id, { p, name });
  }
  return eligible;
}

export function dailyBrief(board, folder) {
  const cards = Array.from(candidates(board, folder), ([id, { p, name }]) => ({ id, name, status: p.status.slice(0, 600) }));
  return { rev: board.state.rev, cards, unavailable: board.sources.filter(s => !s.ok).map(s => s.name) };
}

// Keep the caller's snapshot intact even if a later row fails validation.
export function withUpdates(board, folder, input, at = Date.now()) {
  const { state } = board;
  const now = { ...state.now };
  const eligible = candidates(board, folder);
  if (input?.rev !== state.rev || !Array.isArray(input.updates) || input.updates.length > 3) throw Error('Invalid or stale update.');
  for (const row of input.updates) {
    const p = eligible.get(row?.id)?.p;
    if (!p || typeof row.text !== 'string' || !row.text.trim() || row.text.length > NOW_CHARS || /[\r\n]/.test(row.text)) throw Error('Invalid or changed card.');
    eligible.delete(row.id);
    now[p.key] = { text: row.text.trim(), at, was: p.status, by: 'agent' };
  }
  return { ...state, now };
}
