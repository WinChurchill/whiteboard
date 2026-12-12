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
