// What was recently said in a thread, for whoever writes the "going on" summaries. Read-only, like sources.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { plain, typedPart, isInjected } from './text.mjs';
import { newest } from './sources.mjs';

const KEEP = 14; // latest messages per thread
const LONG = 900;

function claudeTalk(t) {
  const out = [];
  if (!t.transcript) return out;
  for (const line of fs.readFileSync(t.transcript, 'utf8').split('\n')) {
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (j.isSidechain || j.isMeta) continue;
    const content = j.message?.content;
    const text = typeof content === 'string' ? content : (content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    if (!text) continue;
    const at = Date.parse(j.timestamp);
    if (j.type === 'user' && j.origin?.kind === 'human' && !isInjected(text)) out.push({ at, who: 'user', text });
    else if (j.type === 'assistant' && j.message.stop_reason === 'end_turn') out.push({ at, who: 'agent', text });
  }
  return out;
}

function codexTalk(t) {
  const file = newest(process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'), /^thread_history_(\d+)\.sqlite$/);
  if (!file) return [];
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(`
      select created_at_ms at, item_type type, json_extract(item_json,'$.phase') phase,
             coalesce(json_extract(item_json,'$.text'), json_extract(item_json,'$.content[0].text')) text
      from thread_items where thread_id = ? and item_type in ('userMessage','agentMessage')
      order by rollout_ordinal desc limit 200`).all(t.id).reverse()
      .map((r) => ({ at: r.at, who: r.type === 'userMessage' ? 'user' : 'agent', text: r.type === 'userMessage' ? typedPart(r.text) : r.text, phase: r.phase }))
      .filter((m) => m.text && (m.who === 'user' ? !isInjected(m.text) : m.phase === 'final_answer'));
  } finally { db.close(); }
}

export function recentTalk(t) {
  const all = t.src === 'Claude' ? claudeTalk(t) : t.src === 'Codex' ? codexTalk(t) : [];
  return all.slice(-KEEP).map((m) => ({ at: new Date(m.at).toLocaleString('sv'), who: m.who, text: plain(m.text, LONG) }));
}
