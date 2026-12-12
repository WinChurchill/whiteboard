import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Conflict } from './state.mjs';

/** Git facts for one folder. Read-only, takes no locks, and runs none of the repository's own hooks. */
async function gitFacts(board, key) {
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

const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, {
    'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const STATIC = new Map([
  ['/', ['index.html', 'text/html']],
  ['/board.css', ['board.css', 'text/css']],
  ...['board.js', 'setup.mjs', 'layout.mjs'].map(name => ['/' + name, [name, 'text/javascript']]),
]);
export const assets = [...STATIC.values()].map(([name]) => name);

export function createServer({ board, store, folder, port, runtime }) {
  const origin = 'http://127.0.0.1:' + port;
  const hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
  let lastSeen = Date.now();
  const server = http.createServer(async (req, res) => {
    try {
      // Other websites must not be able to read the board or write to it through this browser.
      if (!hosts.has(req.headers.host)) return send(res, 403, { error: 'wrong host' });
      const url = new URL(req.url, origin);
      lastSeen = Date.now();

      if (req.method === 'GET' && STATIC.has(url.pathname)) {
        const [file, type] = STATIC.get(url.pathname);
        return send(res, 200, fs.readFileSync(path.join(folder, 'web', file)), type + '; charset=utf-8');
      }
      if (url.pathname.startsWith('/api/') && req.headers['x-whiteboard'] !== '1') return send(res, 403, { error: 'not from the board' });
      if (req.method === 'GET' && url.pathname === '/api/ping') return send(res, 200, {});
      if (req.method === 'GET' && url.pathname === '/api/setup') return send(res, 200, { folder, runtime });
      if (req.method === 'GET' && url.pathname === '/api/board') return send(res, 200, await board());
      if (req.method === 'GET' && url.pathname === '/api/git') return send(res, 200, await gitFacts(board, url.searchParams.get('key')));
      if (req.method === 'POST' && url.pathname === '/api/state') {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4e6) return send(res, 413, { error: 'too large' });
          chunks.push(chunk);
        }
        const next = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return send(res, 200, { rev: store.save(next) });
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      if (err instanceof Conflict) return send(res, 409, { error: err.message });
      if (err instanceof SyntaxError || err instanceof TypeError) return send(res, 400, { error: 'Bad request' });
      console.error(err);
      send(res, 500, { error: 'Board unavailable' });
    }
  });

  const idle = setInterval(() => {
    if (Date.now() - lastSeen > 2 * 3600e3) server.close();
  }, 60e3).unref();
  server.once('close', () => clearInterval(idle));
  return server;
}
