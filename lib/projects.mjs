// Turns a flat list of threads into projects, by folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dayKey, STRIP_DAYS } from './sources.mjs';

// Match the original Windows keys while keeping case-sensitive folders distinct on Unix.
export const pathKey = (dir) => process.platform === 'win32' ? dir.toLowerCase() : dir;
const HOME = os.homedir();
const realCache = new Map();

/** Resolve junctions so alternate paths to the same folder count as one project. */
function real(dir) {
  if (realCache.has(dir)) return realCache.get(dir);
  let out = dir;
  // Walk up to the deepest folder that still exists, then re-append the rest.
  for (let head = dir, tail = ''; ;) {
    try { out = path.join(fs.realpathSync.native(head), tail); break; } catch { /* missing */ }
    const up = path.dirname(head);
    if (up === head) break;
    tail = path.join(path.basename(head), tail);
    head = up;
  }
  realCache.set(dir, out);
  return out;
}

const hasGit = (dir) => fs.existsSync(path.join(dir, '.git'));

/** Where a folder belongs: { dir, loose }. Loose = a one-off chat, not a project folder. */
export function place(rawDir) {
  let dir = real(path.resolve(rawDir.replace(/^\\\\\?\\/, '')));

  const claudeTree = dir.match(/^(.*)[\\/]\.claude[\\/]worktrees[\\/]/i);
  if (claudeTree) dir = claudeTree[1];

  const codexTree = dir.match(/[\\/]\.codex[\\/]worktrees[\\/][^\\/]+[\\/]([^\\/]+)/i);
  if (codexTree) return { dir, loose: false, worktreeOf: pathKey(codexTree[1]) };

  const oneOff = /[\\/]scratch-workspaces[\\/]/i.test(dir) || /[\\/]\.codex[\\/]\.chatgpt-projects[\\/]/i.test(dir) ||
    (/[\\/]Documents[\\/]Codex([\\/]|$)/i.test(dir) && !hasGit(dir));
  const container = [HOME, path.join(HOME, 'Documents'), path.join(HOME, 'Desktop'), path.parse(dir).root]
    .some((c) => pathKey(c) === pathKey(dir));
  return { dir, loose: oneOff || container };
}

export function buildProjects(threads, merge, now = Date.now()) {
  const placed = threads.map((t) => ({ t, ...place(t.dir) }));
  const roots = [...new Set(placed.filter((p) => !p.loose && !p.worktreeOf).map((p) => pathKey(p.dir)))];

  const rootNames = new Map(placed.map(p => [pathKey(p.dir), p.dir]));
  const groups = new Map();
  for (const p of placed) {
    let low = pathKey(p.dir);
    if (p.worktreeOf) low = roots.find((r) => path.basename(r) === p.worktreeOf) ?? low;
    else if (!p.loose) low = roots.filter((r) => low === r || low.startsWith(r + path.sep)).sort((a, b) => a.length - b.length)[0] ?? low;

    const own = 'dir:' + low;
    const target = resolveMerge(own, merge);
    let g = groups.get(target);
    if (!g) groups.set(target, g = { key: target, loose: true, name: null, dirs: new Set(), threads: [], parts: new Set() });
    if (!p.loose) {
      g.loose = false;
      if (own === target) {
        g.root = rootNames.get(low) ?? p.dir;
        g.name = path.basename(g.root) || g.root;
      }
    } else if (p.t.project && own === target && g.loose) {
      g.loose = false;
      g.name = p.t.project;
    }
    g.dirs.add(p.dir);
    g.parts.add(own);
    g.threads.push({ ...p.t, part: own });
  }

  const days = Array.from({ length: STRIP_DAYS }, (_, i) => dayKey(now - (STRIP_DAYS - 1 - i) * 86400e3));
  return [...groups.values()].map((g) => {
    g.threads.sort((a, b) => b.last - a.last);
    const main = g.threads.filter((t) => !t.side && !t.archived);
    const lead = main[0] ?? g.threads[0];
    const said = g.threads.filter((t) => t.said).sort((a, b) => b.last - a.last)[0];
    const strip = days.map((d) => g.threads.reduce((n, t) => n + (t.saidDays[d] ?? 0), 0));
    return {
      key: g.key,
      loose: g.loose,
      name: g.name ?? lead.title,
      root: g.root ?? null,
      last: Math.max(...g.threads.map((t) => t.last)),
      running: g.threads.some((t) => t.running),
      status: (lead.short || lead.status) || null,
      said: said?.said ?? null,
      strip,
      week: strip.slice(-7).reduce((a, b) => a + b, 0),
      srcs: [...new Set(g.threads.map((t) => t.src))],
      // Older threads' questions have usually been overtaken by newer work, so only the newest thread
      // keeps an old question alive.
      asks: main.filter((t) => t.ask && now - t.last < (t === lead ? 30 : 7) * 86400e3)
        .map((t) => ({ id: `${t.id}@${t.last}`, text: askText(t), title: t.title, src: t.src, at: t.last, url: t.url })),
      parts: [...g.parts],
      threads: g.threads.map(({ id, src, title, last, url, side, archived, running, part }) => ({ id, src, title, last, url, side, archived, running, part })),
    };
  }).sort((a, b) => b.last - a.last);
}

function resolveMerge(key, merge) {
  for (let i = 0; i < 8 && merge[key] && merge[key] !== key; i++) key = merge[key];
  return key;
}

/** Some sessions only say "waiting on your decision"; the thread's title says about what. */
function askText(t) {
  const s = t.ask.replace(/^waiting on you:\s*/i, '');
  const said = s.charAt(0).toUpperCase() + s.slice(1);
  return s.length < 40 ? `${t.title}: ${s}` : said;
}
