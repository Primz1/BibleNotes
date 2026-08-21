/**
 * Local review harness for staged study summaries. Not bundled in the app.
 *
 *   npm run review
 *
 * Localhost only. Keyboard: a approve, e save-edit, r reject, n next, k prev.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

import { openStagingDb } from './study/staging.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const studyDbPath = path.join(root, 'assets', 'bible', 'study.db');
const bibleDbPath = path.join(root, 'assets', 'bible', 'bible.db');

const HOST = '127.0.0.1';
const PORT = Number(process.env.STUDY_REVIEW_PORT) || 8787;

function versesFor(topicId) {
  if (!fs.existsSync(studyDbPath) || !fs.existsSync(bibleDbPath)) return [];
  const study = new Database(studyDbPath, { readonly: true });
  const bible = new Database(bibleDbPath, { readonly: true });
  try {
    const books = new Map(bible.prepare('SELECT id, name FROM books').all().map((b) => [b.id, b.name]));
    const refs = study.prepare(`
      SELECT book_id, chapter, verse_start FROM study_topic_refs
      WHERE topic_id = ? AND is_whole_chapter = 0 AND verse_start IS NOT NULL
      ORDER BY id LIMIT 80
    `).all(topicId);
    const verseStmt = bible.prepare(
      `SELECT text FROM verses WHERE translation='KJV' AND book_id=? AND chapter=? AND verse=?`
    );
    const out = [];
    for (const r of refs) {
      const text = verseStmt.get(r.book_id, r.chapter, r.verse_start)?.text;
      if (!text) continue;
      out.push({ label: `${books.get(r.book_id) ?? ''} ${r.chapter}:${r.verse_start}`, text });
    }
    return out;
  } finally {
    study.close();
    bible.close();
  }
}

/**
 * Roots and the stems worth emphasising, so the reviewer sees the verses the
 * same way a reader will — including why a verse saying "trust" is filed under
 * FAITH. Mirrors src/features/study/emphasis.ts; the two are separate because
 * one runs in Node at build time and the other in the app.
 */
const EMPHASIS_SKIP = new Set(
  ('the and of to in is that for with his he was it thou thy thee ye unto shall lord god be not ' +
   'they them all him from their have are but my me as this will a an on at by or you your we us ' +
   'i so up out').split(' ')
);
const MIN_STEM = 4;

function stemWord(word) {
  let w = String(word).toLowerCase().replace(/[^a-z]/g, '');
  for (const suffix of ['fulness', 'ness', 'eth', 'est', 'ing', 'ed', 'es', 's']) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) return w.slice(0, -suffix.length);
  }
  return w;
}

function rootsFor(topicId) {
  const study = new Database(studyDbPath, { readonly: true });
  try {
    return study
      .prepare(`SELECT strongs_number, lemma, transliteration, definition, renderings, basis
                FROM study_topic_roots WHERE topic_id = ? ORDER BY ordinal`)
      .all(topicId)
      .map((r) => ({ ...r, renderings: JSON.parse(r.renderings || '[]') }));
  } catch {
    return []; // study.db predates study_topic_roots.
  } finally {
    study.close();
  }
}

function stemsFor(topicName, roots) {
  const stems = new Set();
  const add = (w) => {
    const stem = stemWord(w);
    if (stem.length >= MIN_STEM && !EMPHASIS_SKIP.has(stem)) stems.add(stem);
  };
  for (const word of String(topicName).split(/[^A-Za-z]+/)) add(word);
  for (const r of roots) for (const rendering of r.renderings) add(rendering);
  return [...stems];
}

function topics(staging) {
  return staging.prepare(`SELECT * FROM study_topic_summaries ORDER BY topic_name`).all()
    .map((row) => {
      const roots = rootsFor(row.topic_id);
      return {
        ...row,
        verses: versesFor(row.topic_id),
        roots,
        stems: stemsFor(row.topic_name, roots),
      };
    });
}

function page() {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8"/>
<title>Study summary review</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600&family=Literata:ital,opsz,wght@0,7..72,400;1,7..72,400&display=swap" rel="stylesheet"/>
<style>
  :root { --bg:#F9F7F3; --ink:#1A1613; --muted:#6B6259; --line:#E7E2D9; --accent:#9B2C2C; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font-family: "Hanken Grotesk", sans-serif; }
  header { padding: 20px 24px 12px; border-bottom: 1px solid var(--line); display:flex; justify-content:space-between; gap: 16px; }
  h1 { font-size: 18px; font-weight: 600; margin: 0; }
  .progress { color: var(--muted); font-size: 13px; }
  main { display: grid; grid-template-columns: 1fr 1fr; min-height: calc(100vh - 120px); }
  section { padding: 24px; overflow: auto; }
  section.verses { border-left: 1px solid var(--line); }
  .label { font-size: 11px; letter-spacing: .4px; color: var(--muted); text-transform: uppercase; margin-bottom: 8px; }
  textarea { width: 100%; min-height: 160px; border: none; border-bottom: 1px solid var(--line); background: transparent; font-family: "Hanken Grotesk", sans-serif; font-size: 16px; line-height: 1.5; color: var(--ink); resize: vertical; padding: 0 0 12px; }
  textarea:focus { outline: none; }
  .meta { color: var(--muted); font-size: 13px; margin: 12px 0; }
  .verse { margin: 0 0 16px; }
  .ref { color: var(--accent); font-size: 12px; font-variant-numeric: tabular-nums; }
  .text { font-family: Literata, serif; font-size: 16px; line-height: 1.55; margin-top: 4px; }
  .bar { border-top: 1px solid var(--line); padding: 12px 24px; display:flex; gap: 16px; flex-wrap: wrap; }
  button { font-family: inherit; font-size: 14px; background: none; border: none; color: var(--ink); cursor: pointer; padding: 8px 0; }
  button.danger { color: var(--accent); }
  .empty { padding: 48px 24px; color: var(--muted); }
.root { margin-top: 10px; }
.root .lemma { font-family: Literata, Georgia, serif; font-size: 17px; }
.root .translit { color: #6b6b6b; font-size: 13px; }
.root .num { color: #8a5a3b; font-family: ui-monospace, monospace; font-size: 11px; }
/* Same emphasis the app uses: italic, slightly darker — never a highlight. */
.verse .text em { font-style: italic; color: #1a1a1a; font-weight: 500; }
</style>
<body>
<header>
  <h1>Study note review</h1>
  <div class="progress" id="progress"></div>
</header>
<div id="root"></div>
<script>
  let items = [];
  let index = 0;
  let showAll = false;

  async function api(p, opts) {
    const res = await fetch(p, opts);
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }
  function visible() { return showAll ? items : items.filter((t) => t.review_status === 'pending'); }
  function stemWord(word) {
    let w = String(word).toLowerCase().replace(/[^a-z]/g, '');
    for (const suffix of ['fulness','ness','eth','est','ing','ed','es','s']) {
      if (w.length > suffix.length + 2 && w.endsWith(suffix)) return w.slice(0, -suffix.length);
    }
    return w;
  }
  /** Italicise the words carrying the topic's sense, same rule as the app. */
  function emphasise(text, stems) {
    if (!stems.length) return escapeHtml(text);
    return String(text).split(/([A-Za-z]+)/).map((tok) => {
      if (!/^[A-Za-z]+$/.test(tok)) return escapeHtml(tok);
      const stem = stemWord(tok);
      const hit = stem.length >= 4 && stems.some((s) => stem === s || stem.startsWith(s) || s.startsWith(stem));
      return hit ? '<em>' + escapeHtml(tok) + '</em>' : escapeHtml(tok);
    }).join('');
  }
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function render() {
    const list = visible();
    document.getElementById('progress').textContent =
      items.filter((t) => t.review_status !== 'pending').length + ' / ' + items.length + ' reviewed';
    const el = document.getElementById('root');
    if (!list.length) {
      el.innerHTML = '<div class="empty">Nothing left to review. Shift+A shows decided topics.</div>';
      return;
    }
    if (index >= list.length) index = 0;
    const t = list[index];
    el.innerHTML = \`
      <main>
        <section>
          <div class="label">Study note · AI-generated</div>
          <h2 style="margin:0 0 8px;font-size:20px">\${escapeHtml(t.topic_name)}</h2>
          <div class="meta">\${t.contested ? 'Contested · extra scrutiny' : 'Not flagged contested'} · \${escapeHtml(t.model)} · \${t.review_status}</div>
          <textarea id="summary">\${escapeHtml(t.edited_summary || t.summary)}</textarea>
          <div class="meta">Cited: \${escapeHtml(t.supporting_refs)}</div>
          \${(t.roots || []).length ? '<div class="label" style="margin-top:18px">Roots in these passages</div>' + t.roots.map((r) =>
            '<div class="root"><span class="lemma">'+escapeHtml(r.lemma || r.strongs_number)+'</span>'
            + '<span class="translit"> '+escapeHtml(r.transliteration || '')+'</span>'
            + '<span class="num"> '+escapeHtml(r.strongs_number)+'</span>'
            + (r.definition ? '<div class="meta">'+escapeHtml(r.definition)+'</div>' : '')
            + (r.renderings.length ? '<div class="meta">Also rendered: '+escapeHtml(r.renderings.join(', '))+'</div>' : '')
            + '</div>').join('')
            + '<div class="meta" style="margin-top:8px">Renderings are BSB (which carries the tagging); verses shown are KJV.</div>' : ''}
        </section>
        <section class="verses">
          <div class="label">Source verses</div>
          \${(t.verses || []).map((v) => '<div class="verse"><div class="ref">'+escapeHtml(v.label)+'</div><div class="text">'+emphasise(v.text, t.stems || [])+'</div></div>').join('') || '<div class="meta">No verse text attached.</div>'}
        </section>
      </main>
      <div class="bar">
        <button data-act="approve">Approve (a)</button>
        <button data-act="edit">Save edit (e)</button>
        <button class="danger" data-act="reject">Reject (r)</button>
        <button data-act="prev">Prev (k)</button>
        <button data-act="next">Next (n)</button>
      </div>\`;
    el.querySelectorAll('button').forEach((b) => b.onclick = () => act(b.dataset.act));
  }
  async function act(kind) {
    const list = visible();
    const t = list[index];
    if (kind === 'next') { index++; render(); return; }
    if (kind === 'prev') { index = Math.max(0, index - 1); render(); return; }
    if (!t) return;
    const summary = document.getElementById('summary')?.value ?? t.summary;
    await api('/api/decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: t.id, action: kind, edited_summary: summary, reviewed_by: 'local' }),
    });
    items = await api('/api/topics');
    render();
  }
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'TEXTAREA' && e.key !== 'Escape') return;
    if (e.key === 'A' && e.shiftKey) { showAll = !showAll; index = 0; render(); }
    else if (e.key === 'a') act('approve');
    else if (e.key === 'e') act('edit');
    else if (e.key === 'r') act('reject');
    else if (e.key === 'n' || e.key === 'j') act('next');
    else if (e.key === 'k') act('prev');
  });
  api('/api/topics').then((rows) => { items = rows; render(); });
</script>
</body>
</html>`;
}

function main() {
  const staging = openStagingDb();
  const decide = staging.prepare(`
    UPDATE study_topic_summaries
    SET review_status = ?, edited_summary = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ?
  `);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      res.writeHead(403); res.end(); return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page());
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/topics') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(topics(staging)));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/decide') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const now = new Date().toISOString();
        if (body.action === 'approve') {
          decide.run('approved', null, body.reviewed_by ?? 'local', now, body.id);
        } else if (body.action === 'edit') {
          decide.run('edited', body.edited_summary ?? '', body.reviewed_by ?? 'local', now, body.id);
        } else if (body.action === 'reject') {
          decide.run('rejected', null, body.reviewed_by ?? 'local', now, body.id);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    res.writeHead(404); res.end();
  });

  server.listen(PORT, HOST, () => {
    console.log(`Review harness on http://${HOST}:${PORT} (local only)`);
    console.log('Keyboard: a approve · e save edit · r reject · n next · k prev');
  });
}

main();
