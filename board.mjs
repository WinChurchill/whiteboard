import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { readAll } from './lib/sources.mjs';
import { buildProjects } from './lib/projects.mjs';
import { createStore } from './lib/state.mjs';
import { runCommand } from './lib/cli.mjs';
import { createServer, assets } from './lib/server.mjs';

const HERE = import.meta.dirname;
const PORT = Number(process.env.WHITEBOARD_PORT ?? 4177);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const store = createStore(path.join(HERE, 'data'));
const runtime = path.relative(path.join(HERE, 'runtime'), path.dirname(process.execPath)) === ''
  ? './runtime/' + path.basename(process.execPath) : 'node';
const look = () => assets.map(f => fs.statSync(path.join(HERE, 'web', f)).mtimeMs).join();

let cached = null;
let reading = null;
async function scan() {
  if (cached && Date.now() - cached.at < 10e3) return cached;
  reading ??= readAll().then((r) => (cached = { ...r, at: Date.now() })).finally(() => (reading = null));
  return reading;
}

async function board() {
  const { threads, sources, at } = await scan();
  const state = store.read();
  return { at, look: look(), sources, state, projects: buildProjects(threads, state.merge) };
}

function openWindow() {
  if (process.platform === 'win32') {
    // Edge ships with Windows; --app gives the board its own window with no tabs or address bar.
    spawn('cmd', ['/c', 'start', '', 'msedge', `--app=${ORIGIN}`, '--window-size=1500,1000'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else {
    const browser = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [ORIGIN], { detached: true, stdio: 'ignore' });
    browser.on('error', () => console.warn('Open ' + ORIGIN + ' in a browser.'));
    browser.unref();
  }
}

const app = { board, scan, store, folder: HERE, port: PORT, runtime };
if (!(await runCommand(process.argv.slice(2), app))) {
  const server = createServer(app);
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
}
