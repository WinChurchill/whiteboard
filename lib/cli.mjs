import fs from 'node:fs';
import path from 'node:path';
import { NOW_CHARS, dailyBrief, withUpdates } from './daily.mjs';

export async function runCommand(args, { board, scan, store, folder }) {
  if (args.includes('--dump')) {
    const t = Date.now();
    const b = await board();
    console.log(JSON.stringify({ ms: Date.now() - t, sources: b.sources, projects: b.projects }, null, 1));
    return true;
  }

  if (args.includes('--daily') || args.includes('--apply-daily')) {
    const snapshot = await board();
    if (args.includes('--daily')) {
      console.log(JSON.stringify(dailyBrief(snapshot, folder)));
      return true;
    }
    const file = path.join(folder, 'daily-update.json');
    const input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const next = withUpdates(snapshot, folder, input);
    if (input.updates.length) store.save(next);
    console.log('Updated ' + input.updates.length + ' summaries.');
    return true;
  }
  const option = (flag) => { const i = args.indexOf(flag); return i < 0 ? null : args[i + 1]; };
  if (args.includes('--brief')) {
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
    return true;
  }
  if (args.includes('--missing') || option('--describe')) {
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
      store.save(state);
    }
    const bare = onBoard.filter((p) => !state.why[p.key]);
    console.log(bare.length ? JSON.stringify(bare.map((p) => ({ key: p.key, name: nameOf(p), folder: p.root, status: p.status, lastSaid: p.said })), null, 1) : 'Every card has a description.');
    return true;
  }
  return false;
}
