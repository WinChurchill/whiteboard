import fs from 'node:fs';
import path from 'node:path';

const EMPTY = { rev: 0, names: {}, merge: {}, place: {}, why: {}, now: {}, note: {}, due: {}, hide: {}, done: {}, custom: {} };


export class Conflict extends Error {}

export function normalizeState(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid board.');
  const result = structuredClone(EMPTY);
  for (const key of Object.keys(result)) {
    const v = value[key] ?? result[key];
    if (key === 'rev' ? !Number.isSafeInteger(v) || v < 0 : typeof v !== 'object' || Array.isArray(v)) {
      throw new TypeError('Invalid board field: ' + key);
    }
    result[key] = v;
  }
  return result;
}

export function createStore(directory) {
  const file = path.join(directory, 'board.json');
  const read = () => normalizeState(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
  // Scheduled commands and interactive saves may run in separate processes.
  function save(next) {
    const clean = normalizeState(next);
    fs.mkdirSync(directory, { recursive: true });
    const lock = file + '.lock';
    try {
      fs.mkdirSync(lock);
    } catch (err) {
      if (err.code === 'EEXIST') throw new Conflict('Board is busy.');
      throw err;
    }
    try {
      if (read().rev !== clean.rev) throw new Conflict('Board changed elsewhere.');
      clean.rev++;
      fs.writeFileSync(file + '.tmp', JSON.stringify(clean, null, 1));
      if (fs.existsSync(file)) fs.copyFileSync(file, path.join(directory, 'board.backup.json'));
      fs.renameSync(file + '.tmp', file);
      return clean.rev;
    } finally {
      fs.rmdirSync(lock);
    }
  }
  return { read, save };
}
