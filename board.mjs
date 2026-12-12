// The board listens on loopback only. Optional agent summaries run separately.
//   node board.mjs          start (quits by itself two hours after the window closes)
//   node board.mjs --open   start and open the board in its own window
//   node board.mjs --dump   print what the board sees, then exit
//   node board.mjs --missing              list the projects that have no description yet
//   node board.mjs --brief                print the Now cards and what was recently said in them, for writing "now"
//   node board.mjs --describe file.json   add descriptions: { "<key or name>": { "why": [4 sentences], "now": "..." } }
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

process.removeAllListeners('warning');
process.on('warning', (w) => { if (!/SQLite/.test(w.message)) console.warn(w.message); });
const { readAll } = await import('./sources.mjs');
const { buildProjects } = await import('./projects.mjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.WHITEBOARD_PORT ?? 4177);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DATA = path.join(HERE, 'data');
const STATE_FILE = path.join(DATA, 'board.json');
const EMPTY = { rev: 0, names: {}, merge: {}, place: {}, why: {}, now: {}, note: {}, due: {}, hide: {}, done: {}, custom: {} };

/** Changes whenever the page's own files do, so open windows know to reload. */
const LOOK = () => ['index.html', 'board.js', 'board.css'].map((f) => fs.statSync(path.join(HERE, f)).mtimeMs).join();

// ---- your own marks (positions, notes, names)

function loadState() {
  if (!fs.existsSync(STATE_FILE)) return structuredClone(EMPTY);
  return { ...structuredClone(EMPTY), ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
}

function saveState(next) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 1));
  if (fs.existsSync(STATE_FILE)) fs.copyFileSync(STATE_FILE, path.join(DATA, 'board.backup.json'));
  fs.renameSync(tmp, STATE_FILE);
}

// ---- what the agents have been doing

let cached = null;
let reading = null;
async function scan() {
  if (cached && Date.now() - cached.at < 10e3) return cached;
  reading ??= readAll().then((r) => (cached = { ...r, at: Date.now() })).finally(() => (reading = null));
  return reading;
}

async function board() {
  const { threads, sources, at } = await scan();
  const state = loadState();
  return { at, look: LOOK(), sources, state, projects: buildProjects(threads, state.merge) };
}

/** Git facts for one folder. Read-only, takes no locks, and runs none of the repository's own hooks. */
async function gitFacts(key) {
  const project = (await board()).projects.find((p) => p.key === key);
  if (!project?.root || !fs.existsSync(path.join(project.root, '.git'))) return { git: false, root: project?.root ?? null };
  const git = (...args) => new Promise((ok) => execFile('git',
    ['-c', 'core.fsmonitor=false', '-C', project.root, ...args],
    { timeout: 6000, windowsHide: true, maxBuffer: 1 << 24, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
    (err, out) => ok(err ? null : out.trim())));
  const [branch, commit, dirty] = await Promise.all([
    git('branch', '--show-current'), git('log', '-1', '--format=%cr, %s'), git('status', '--porcelain'),
  ]);
  return { git: true, root: project.root, branch, commit, dirty: dirty === null ? null : dirty.split('\n').filter(Boolean).length };
}

// ---- web

const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, {
    'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const STATIC = { '/': ['index.html', 'text/html; charset=utf-8'], '/board.js': ['board.js', 'text/javascript; charset=utf-8'], '/board.css': ['board.css', 'text/css; charset=utf-8'] };
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

let lastSeen = Date.now();
const server = http.createServer(async (req, res) => {
  try {
    // Other websites must not be able to read the board or write to it through this browser.
    if (!HOSTS.has(req.headers.host)) return send(res, 403, { error: 'wrong host' });
    const url = new URL(req.url, ORIGIN);
    lastSeen = Date.now();

    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      return send(res, 200, fs.readFileSync(path.join(HERE, file)), type);
    }
    if (url.pathname.startsWith('/api/') && req.headers['x-whiteboard'] !== '1') return send(res, 403, { error: 'not from the board' });
    if (req.method === 'GET' && url.pathname === '/api/ping') return send(res, 200, {});
    if (req.method === 'GET' && url.pathname === '/api/setup') return send(res, 200, { folder: HERE });
    if (req.method === 'GET' && url.pathname === '/api/board') return send(res, 200, await board());
    if (req.method === 'GET' && url.pathname === '/api/git') return send(res, 200, await gitFacts(url.searchParams.get('key')));
    if (req.method === 'POST' && url.pathname === '/api/state') {
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 4e6) return send(res, 413, { error: 'too large' }); }
      const next = JSON.parse(body);
      const now = loadState();
      if (next.rev !== now.rev) return send(res, 409, { error: 'changed elsewhere' });
      const clean = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, next[k] ?? EMPTY[k]]));
      clean.rev = now.rev + 1;
      saveState(clean);
      return send(res, 200, { rev: clean.rev });
    }
    send(res, 404, { error: 'not found' });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: String(err.message ?? err) });
  }
});

function openWindow() {
  if (process.platform === 'win32') {
    // Edge ships with Windows; --app gives the board its own window with no tabs or address bar.
    spawn('cmd', ['/c', 'start', '', 'msedge', `--app=${ORIGIN}`, '--window-size=1500,1000'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [ORIGIN], { detached: true, stdio: 'ignore' }).unref();
}

if (process.argv.includes('--dump')) {
  const t = Date.now();
  const b = await board();
  console.log(JSON.stringify({ ms: Date.now() - t, sources: b.sources, projects: b.projects }, null, 1));
  process.exit(0);
}

const NOW_CHARS = 230; // what fits on a Now card
// Export only names and status excerpts. These can still contain private information.
if (process.argv.includes('--daily') || process.argv.includes('--apply-daily')) {
  const { state, projects } = await board();
  const eligible = new Map();
  for (const p of projects) {
    const old = state.now[p.key];
    if (state.hide[p.key] || state.place[p.key]?.zone !== 'now' || old?.by === 'you') continue;
    if (p.key === 'dir:' + HERE.toLowerCase() || !p.status?.trim()) continue;
    if (old && old.was === p.status) continue;
    const name = state.names[p.key] || p.name;
    const id = createHash('sha256').update(JSON.stringify([p.key, name, p.status, p.last, state.rev])).digest('hex').slice(0, 16);
    eligible.set(id, { p, name });
  }
  if (!process.argv.includes('--apply-daily')) {
    const cards = Array.from(eligible, ([id, { p, name }]) => ({ id, name, status: p.status.slice(0, 600) }));
    console.log(JSON.stringify({ rev: state.rev, cards, unavailable: (await scan()).sources.filter(s => !s.ok).map(s => s.name) }));
    process.exit(0);
  }
  const reject = (reason) => { console.error(reason + ' No changes saved.'); process.exit(1); };
  const file = path.join(HERE, 'daily-update.json');
  const input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (input?.rev !== state.rev || !Array.isArray(input.updates) || input.updates.length > 3) reject('Invalid or stale update.');
  for (const row of input.updates) {
    const p = eligible.get(row?.id)?.p;
    if (!p || typeof row.text !== 'string' || !row.text.trim() || row.text.length > NOW_CHARS || /[\r\n]/.test(row.text)) reject('Invalid or changed card.');
    eligible.delete(row.id);
    state.now[p.key] = { text: row.text.trim(), at: Date.now(), was: p.status, by: 'agent' };
  }
  if (input.updates.length) {
    if (loadState().rev !== state.rev) reject('Board changed.');
    state.rev++;
    saveState(state);
  }
  console.log('Updated ' + input.updates.length + ' summaries.');
  process.exit(0);
}
const option = (flag) => { const i = process.argv.indexOf(flag); return i < 0 ? null : process.argv[i + 1]; };
if (process.argv.includes('--brief')) {
  const { recentTalk } = await import('./brief.mjs');
  const { threads } = await scan();
  const { state, projects } = await board();
  const full = new Map(threads.map((t) => [t.id, t]));
  const cards = projects.filter((p) => state.place[p.key]?.zone === 'now' && !state.hide[p.key]).map((p) => {
    const now = state.now[p.key];
    const card = { name: state.names[p.key] || p.name, why: state.why[p.key], current: now?.text ?? null, writtenBy: now?.by ?? 'agent',
      written: now ? new Date(now.at).toLocaleString('sv') : null, needsUpdate: !now || p.last > now.at || p.status !== now.was };
    if (!card.needsUpdate) return card;
    const recent = p.threads.filter((t) => !t.side && !t.archived).filter((t, i) => i === 0 || t.last > (now?.at ?? 0)).slice(0, 4);
    card.threads = recent.map((t) => ({ app: t.src, title: t.title, last: new Date(t.last).toLocaleString('sv'), working: t.running, status: full.get(t.id).status, messages: recentTalk(full.get(t.id)) }));
    return card;
  });
  console.log(JSON.stringify({ today: new Date().toLocaleString('sv'), cards }, null, 1));
  process.exit(0);
}
if (process.argv.includes('--missing') || option('--describe')) {
  const { state, projects } = await board();
  const onBoard = projects.filter((p) => state.place[p.key] && !state.hide[p.key]);
  const nameOf = (p) => state.names[p.key] || p.name;
  if (option('--describe')) {
    for (const [id, d] of Object.entries(JSON.parse(fs.readFileSync(option('--describe'), 'utf8')))) {
      const p = onBoard.find((p) => p.key === id || nameOf(p) === id);
      if (!p) { console.log('No such card: ' + id); continue; }
      if (d.now?.length > NOW_CHARS) { console.log(`Not saved, ${d.now.length} characters and the limit is ${NOW_CHARS}: ${id}`); continue; }
      if (d.why) state.why[p.key] = d.why;
      if (d.now) state.now[p.key] = { text: d.now, at: Date.now(), was: p.status };
    }
    state.rev++;
    saveState(state);
  }
  const bare = onBoard.filter((p) => !state.why[p.key]);
  console.log(bare.length ? JSON.stringify(bare.map((p) => ({ key: p.key, name: nameOf(p), folder: p.root, status: p.status, lastSaid: p.said })), null, 1) : 'Every card has a description.');
  process.exit(0);
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') { // already running: just show it
    if (process.argv.includes('--open')) openWindow();
    console.log('The whiteboard is already running at ' + ORIGIN);
    setTimeout(() => process.exit(0), 500);
  } else throw err;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('Whiteboard: ' + ORIGIN);
  if (process.argv.includes('--open')) openWindow();
  scan();
});
setInterval(() => { if (Date.now() - lastSeen > 2 * 3600e3) process.exit(0); }, 60e3).unref();
