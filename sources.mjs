// Reads what Claude, Codex and DSH already save on this machine. Never writes to any of them.
// Each reader returns threads shaped like:
//   { id, src, title, dir, last, created, side, status, ask, running, said, saidDays, url, project? }
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const HOME = os.homedir();
const DAY = 86400e3;
export const STRIP_DAYS = 14;

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (file) => { try { fs.statSync(file); return true; } catch { return false; } };
const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

/** Local calendar day, so "today" matches the clock on the wall rather than UTC. */
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Strips markdown and injected blocks so agent text reads as one plain line. */
export function plain(text, max = 260) {
  let s = String(text ?? '')
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ' ')
    .replace(/<\/?pasted_content[^>]*>/g, ' ')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return s;
}

/** The opening sentence or two of an agent's answer, short enough for a card. */
export function gist(text, max = 170) {
  let s = String(text ?? '');
  const note = s.match(/<message>([\s\S]*?)<\/message>/); // automation replies wrap their text
  if (note) s = note[1];
  s = plain(s.replace(/^\s*\|.*\|\s*$/gm, ' '), 1200);
  let out = '';
  for (const part of s.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)) {
    if (out.length > 70 && (out + ' ' + part).length > max) break;
    out = out ? out + ' ' + part : part;
    if (out.length > max * 0.6) break;
  }
  return plain(out, max);
}

/** Codex prefixes attachments to the typed message; keep only what was typed. */
export function typedPart(text) {
  const s = String(text ?? '');
  const reply = s.match(/<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>/);
  if (reply) {
    try { return JSON.parse(reply[1]).map((r) => r.answer).filter(Boolean).join(' / '); } catch { return ''; }
  }
  const m = s.match(/## My request(?: for Codex)?:\s*([\s\S]*)$/i);
  return m ? m[1] : s;
}
export const isInjected = (text) => /^\s*<(?!pasted_content)/.test(text) || /^This session is being continued/.test(text);

/** The question an answer ends on, or null when it does not end on one. */
export function closingQuestion(text) {
  const clean = String(text ?? '').replace(/```[\s\S]*?```/g, ' ').trim();
  const lastPara = plain(clean.split(/\n\s*\n/).pop() ?? '', 2000);
  const m = lastPara.match(/([^.!?…]*\?)["')\]]*\s*$/);
  return m && m[1].trim().length > 8 ? plain(m[1], 220) : null;
}

// ---------------------------------------------------------------- Claude

const promptCache = new Map(); // transcript path -> { size, prompts: [{ id, at, text }] }

/** Counts messages the person typed (not agents, not notifications), reading only newly added bytes. */
async function claudePrompts(file, cutoff) {
  const stat = fs.statSync(file);
  if (stat.mtimeMs < cutoff) return null;
  let c = promptCache.get(file);
  if (!c || stat.size < c.size) c = { size: 0, prompts: [] };
  if (stat.size === c.size) return c;

  const take = (line) => {
    if (!line.includes('"type":"user"') || !line.includes('"kind":"human"')) return;
    let j;
    try { j = JSON.parse(line); } catch { return; }
    if (j.type !== 'user' || j.isSidechain || j.isMeta || j.origin?.kind !== 'human') return;
    const content = j.message?.content;
    const text = typeof content === 'string' ? content : (content ?? []).find((b) => b.type === 'text')?.text;
    if (!text || isInjected(text)) return;
    const at = Date.parse(j.timestamp);
    c.prompts.push({ id: j.uuid, at, text: plain(text, 200) });
  };

  let rest = Buffer.alloc(0);
  let consumed = c.size;
  for await (const chunk of fs.createReadStream(file, { start: c.size, end: stat.size - 1, highWaterMark: 1 << 22 })) {
    let buf = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    let from = 0;
    for (let nl; (nl = buf.indexOf(10, from)) !== -1; from = nl + 1) take(buf.toString('utf8', from, nl));
    consumed += from; // `rest` is not counted until its line is complete
    rest = buf.subarray(from);
  }
  c.size = consumed; // a half-written last line is re-read next time
  promptCache.set(file, c);
  return c;
}

function claudeSessionDirs() {
  const appRoots = [
    path.join(process.env.APPDATA ?? path.join(HOME, 'AppData/Roaming'), 'Claude'),
    path.join(HOME, 'Library/Application Support/Claude'),
  ];
  const data = path.join(process.env.LOCALAPPDATA ?? path.join(HOME, 'AppData/Local'), 'Claude-Data');
  for (const e of list(data)) if (e.isDirectory()) appRoots.push(path.join(data, e.name));
  return appRoots.map((r) => path.join(r, 'claude-code-sessions')).filter(exists);
}

async function readClaude(now) {
  const roots = claudeSessionDirs();
  if (!roots.length) throw new Error('no Claude session folder found');

  const files = [];
  const walk = (dir) => {
    for (const e of list(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^local_.*\.json$/.test(e.name)) files.push(p);
    }
  };
  roots.forEach(walk);

  const transcripts = new Map();
  const projects = path.join(HOME, '.claude/projects');
  for (const d of list(projects)) {
    if (!d.isDirectory()) continue;
    for (const f of list(path.join(projects, d.name))) {
      if (f.name.endsWith('.jsonl')) transcripts.set(f.name.slice(0, -6), path.join(projects, d.name, f.name));
    }
  }

  const busy = new Set();
  for (const e of list(path.join(HOME, '.claude/sessions'))) {
    if (!e.name.endsWith('.json')) continue;
    try {
      const s = readJson(path.join(HOME, '.claude/sessions', e.name));
      process.kill(s.pid, 0); // throws when that process is gone
      if (s.status === 'busy') busy.add(s.sessionId);
    } catch { /* stale or half-written */ }
  }

  const sessions = [];
  let unreadable = 0;
  for (const file of files) {
    try { sessions.push(readJson(file)); } catch { unreadable++; }
  }

  // A forked chat's transcript repeats its parent's messages under the same ids. Oldest session first,
  // so each message counts once, for the chat it was really typed in.
  sessions.sort((a, b) => a.createdAt - b.createdAt);
  const counted = new Set();
  const threads = [];
  for (const j of sessions) {
    if (j.scheduledTaskId) continue;
    const running = busy.has(j.cliSessionId);
    const post = j.postTurnSummary;
    const asked = j.turnWrapUp?.needsUser || (post?.status_category === 'blocked' ? post.needs_action : null);
    const tx = transcripts.get(j.cliSessionId);
    const own = ((tx && await claudePrompts(tx, now - STRIP_DAYS * DAY))?.prompts ?? []).filter((m) => !counted.has(m.id) && counted.add(m.id));
    const saidDays = {};
    for (const m of own) if (now - m.at <= STRIP_DAYS * DAY) saidDays[dayKey(m.at)] = (saidDays[dayKey(m.at)] ?? 0) + 1;
    threads.push({
      id: j.sessionId,
      src: 'Claude',
      title: plain(j.title || 'Untitled', 90),
      dir: j.cwd,
      transcript: tx ?? null,
      last: j.lastActivityAt,
      created: j.createdAt,
      archived: !!j.isArchived,
      side: !!(j.btwLoweredFrom || j.forkedFromSessionId) || /^(btw:|side chat$)/i.test(j.title ?? ''),
      status: plain(j.turnWrapUp?.description || post?.status_detail || ''),
      short: plain(post?.status_detail || ''),
      ask: running || !asked ? null : plain(asked, 220),
      running,
      said: own.at(-1)?.text ?? null,
      saidDays,
      url: `claude://code/continue?session=${encodeURIComponent(j.sessionId)}`,
    });
  }
  return { threads, note: unreadable ? `${unreadable} unreadable` : null };
}

// ---------------------------------------------------------------- Codex

export const newest = (dir, re) => list(dir)
  .map((e) => [Number(e.name.match(re)?.[1] ?? -1), path.join(dir, e.name)])
  .filter(([n]) => n >= 0)
  .sort((a, b) => b[0] - a[0])[0]?.[1];

function readCodex(now) {
  const root = process.env.CODEX_HOME ?? path.join(HOME, '.codex');
  const stateFile = newest(root, /^state_(\d+)\.sqlite$/);
  const histFile = newest(root, /^thread_history_(\d+)\.sqlite$/);
  if (!stateFile) throw new Error('no Codex thread database found');

  const state = new DatabaseSync(stateFile, { readOnly: true });
  const hist = histFile ? new DatabaseSync(histFile, { readOnly: true }) : null;
  try {
    const rows = state.prepare(`
      select id, name, preview, cwd, archived, created_at, recency_at, updated_at, thread_source
      from threads
      where source in ('vscode','cli') and coalesce(thread_source,'') not in ('subagent','guardian_review')
    `).all();

    const projectName = new Map();
    try {
      for (const r of state.prepare('select p.name, r.path from project_roots r join projects p on p.id = r.project_id').all()) {
        projectName.set(r.path.toLowerCase(), r.name);
      }
    } catch { /* older schema */ }

    const lastTurn = hist?.prepare('select turn_id, status, started_at from thread_turns where thread_id = ? order by rollout_ordinal desc limit 1');
    const lastAnswer = hist?.prepare(`
      select json_extract(i.item_json,'$.text') text
      from thread_turns t join thread_items i
        on i.thread_id = t.thread_id and i.turn_id = t.turn_id and i.item_id = t.final_agent_item_id
      where t.thread_id = ? order by t.rollout_ordinal desc limit 1`);
    const userItems = hist?.prepare(`
      select created_at_ms at, json_extract(item_json,'$.content[0].text') text
      from thread_items where thread_id = ? and item_type = 'userMessage'
      order by rollout_ordinal desc limit 400`);

    const threads = rows.map((r) => {
      const recent = (r.recency_at || r.updated_at) * 1000;
      const t = {
        id: r.id,
        src: 'Codex',
        title: plain(r.name || r.preview || 'Untitled', 90),
        dir: r.cwd.replace(/^\\\\\?\\/, ''),
        last: recent,
        created: r.created_at * 1000,
        archived: !!r.archived,
        side: /\[sub[\]/]|^Codex Companion Task/.test(r.name || r.preview || ''),
        status: '', short: '', ask: null, running: false, said: null, saidDays: {},
        url: `codex://threads/${encodeURIComponent(r.id)}`,
      };
      t.project = projectName.get(t.dir.toLowerCase()) ?? null;
      if (!hist || now - recent > 45 * DAY) return t;

      for (const item of userItems.all(r.id)) {
        if (now - item.at > STRIP_DAYS * DAY && t.said) break;
        const text = typedPart(item.text);
        if (!text.trim() || isInjected(text)) continue;
        t.said ??= plain(text, 200);
        if (now - item.at <= STRIP_DAYS * DAY && r.thread_source !== 'agent_created_thread') {
          t.saidDays[dayKey(item.at)] = (t.saidDays[dayKey(item.at)] ?? 0) + 1;
        }
      }
      const turn = lastTurn.get(r.id);
      // A turn left "inProgress" by a crash stays that way for ever, so also require recent movement.
      t.running = turn?.status === 'inProgress' && now - Math.max(r.updated_at * 1000, (turn.started_at ?? 0) * 1000) < 20 * 60e3;
      const answer = lastAnswer.get(r.id)?.text;
      if (answer) {
        t.status = gist(answer);
        if (!t.running && turn?.status === 'completed') t.ask = closingQuestion(answer);
      }
      return t;
    });
    return { threads, note: hist ? null : 'no turn history' };
  } finally {
    state.close();
    hist?.close();
  }
}

// ---------------------------------------------------------------- DSH

function readDsh() {
  const root = path.join(HOME, '.dsh');
  const cache = path.join(root, 'storages/session_projcache/sessions');
  if (!exists(cache)) throw new Error('no DSH session cache found');
  const threads = [];
  let unreadable = 0;
  for (const e of list(cache)) {
    if (!e.name.endsWith('.json')) continue;
    let rec;
    try { rec = readJson(path.join(cache, e.name)).record; } catch { unreadable++; continue; }
    const rows = rec.rows ?? {};
    const val = (k) => rows[k]?.val;
    if (val('subagent')?.identity || val('sessionListMetadata')?.blank) continue;
    const turn = val('turnOutline')?.turns?.at(-1);
    const question = val('userQuestions')?.questions?.active?.[0];
    threads.push({
      id: e.name.slice(0, -5),
      src: 'DSH',
      title: plain(val('title') || 'Untitled', 90),
      dir: rec.identity.cwd,
      last: val('sessionListMetadata')?.lastPromptAt ?? rec.identity.createdAt,
      created: rec.identity.createdAt,
      archived: false,
      side: false,
      status: gist(turn?.response),
      short: '',
      ask: question ? plain(question.question ?? question.text ?? 'A question is open in DSH', 220) : null,
      running: false,
      said: turn?.prompt ? plain(turn.prompt, 200) : null,
      saidDays: {},
      url: null, // DSH has no link to a specific session
    });
  }
  return { threads, note: unreadable ? `${unreadable} unreadable` : null };
}

// ---------------------------------------------------------------- all

/** One broken harness must not blank the board, so each reports its own failure. */
export async function readAll(now = Date.now()) {
  const threads = [];
  const sources = [];
  for (const [name, read] of [['Claude', readClaude], ['Codex', readCodex], ['DSH', readDsh]]) {
    try {
      const r = await read(now);
      threads.push(...r.threads.filter((t) => t.dir && t.last)); // the app may be mid-way through writing one
      sources.push({ name, ok: true, count: r.threads.length, note: r.note });
    } catch (err) {
      sources.push({ name, ok: false, count: 0, note: String(err.message ?? err) });
    }
  }
  return { threads, sources };
}
