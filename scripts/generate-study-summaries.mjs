/**
 * Build-time topic summaries. Never imported by the app.
 *
 * Writes to data/study-staging.db only. `npm run build:study` copies
 * approved/edited rows into study.db. Re-runs with the same prompt_version
 * skip topics that already have a staging row (cache by topic_id + version).
 *
 *   npm run generate:study-summaries -- --topic "JOY"
 *   npm run generate:study-summaries
 *   npm run generate:study-summaries -- --all
 *
 * Default: local Ollama OpenAI-compatible chat/completions. No API key.
 * Override STUDY_SUMMARY_BASE_URL / STUDY_SUMMARY_MODEL for other models
 * (e.g. muse-glimmer:30b) or a cloud OpenAI-shaped endpoint.
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

import { PROMPT_VERSION, STAGING_PATH, openStagingDb } from './study/staging.mjs';
import { loadEnv } from './study/load-env.mjs';

loadEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const bibleDbPath = path.join(root, 'assets', 'bible', 'bible.db');
const studyDbPath = path.join(root, 'assets', 'bible', 'study.db');
const lastRunPath = path.join(root, 'data', 'study-summary-last-run.json');

const DEFAULT_MODEL = 'gemini-3.6-flash';
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const DEFAULT_NUM_CTX = 32_768;
const OUTPUT_RESERVE_TOKENS = 6_144;
const MAX_INDEXED_REFS = 80;
const MAX_RATE_LIMIT_RETRIES = 6;
const MAX_JSON_RETRIES = 2;

/**
 * Pacing and batching both depend on which endpoint is in use, so their
 * defaults are resolved once the base URL is known (see resolveTuning). An
 * explicit environment variable always wins.
 */
const REQUEST_DELAY_ENV = process.env.STUDY_SUMMARY_REQUEST_DELAY_MS ?? process.env.STUDY_SUMMARY_DELAY_MS;
const STAGE1_BATCH_ENV = process.env.STUDY_SUMMARY_STAGE1_BATCH;

/**
 * Local models and hosted ones fail in opposite directions.
 *
 * A hosted model handles all 76 passages in one call without complaint, and the
 * scarce resource is *requests*: Gemini's free tier allows about five a minute,
 * so batching Stage 1 into eight calls would turn one topic into ten requests
 * and spend the whole budget on pacing. Locally the opposite holds -- requests
 * are free, but one 76-passage generation is too much work for a 9B model on a
 * 6GB card, which is what killed the earlier run.
 *
 * So: batch locally, single-call remotely, and pace only when remote.
 */
function resolveTuning(baseUrl) {
  const local = isOllamaLocal(baseUrl) || isLocalUrl(baseUrl);
  const delayMs = Number(REQUEST_DELAY_ENV ?? (local ? 0 : 13_000));
  // Both endpoints need batching, for opposite reasons. Locally the limit is
  // how much work one generation can be; remotely it is how much JSON one
  // response can hold -- SALVATION's 80 passages came back truncated mid-object
  // at ~12k characters, which no amount of input headroom would have fixed.
  // Hosted batches stay large so a topic costs few requests against the rate
  // limit; local ones stay small so each generation finishes.
  const stage1Batch = Math.max(1, Number(STAGE1_BATCH_ENV ?? (local ? 10 : 20)));
  return { local, delayMs, stage1Batch };
}
const NUM_CTX = Number(process.env.STUDY_SUMMARY_NUM_CTX ?? DEFAULT_NUM_CTX);
/** Local generation can run many minutes; Node's default fetch headersTimeout is 300s. */
const REQUEST_TIMEOUT_MS = Number(process.env.STUDY_SUMMARY_REQUEST_TIMEOUT_MS ?? 60 * 60 * 1000);
const NUM_PREDICT = Number(process.env.STUDY_SUMMARY_NUM_PREDICT ?? 16_384);

function postJson(urlString, { headers, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlString);
    const lib = u.protocol === 'https:' ? https : http;
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    const req = lib.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Model request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Keep in sync with src/features/study/topicCache.ts FEATURED_TOPICS. */
const FEATURED_TOPICS = [
  'JESUS, THE CHRIST',
  'SALVATION',
  'GRACE OF GOD',
  'FAITH',
  'LOVE',
  'PRAYER',
  'MERCY',
  'HOLY SPIRIT',
  'FORGIVENESS',
  'REPENTANCE',
  'HOPE',
  'PEACE',
  'WISDOM',
  'JOY',
  'RIGHTEOUSNESS',
  'OBEDIENCE',
  'HUMILITY',
  'THANKFULNESS',
  'WORSHIP',
  'TEMPTATION',
];

const CONTESTED_NAMES = new Set([
  'ELECTION',
  'PREDESTINATION',
  'BAPTISM',
  'BAPTISM WITH THE HOLY GHOST',
  'SABBATH',
]);

const EVIDENCE_RULE = `EVIDENCE RULE:
Every substantive claim must be traceable to one or more supplied Scripture passages (the TARGET verses). Do not introduce a theological claim solely because it is commonly associated with the topic. If the supplied passages do not establish a conclusion, do not present that conclusion as though the passages establish it.

Distinguish DIRECTLY STATED (the target verse says it) from REASONABLE INFERENCE (follows from the target plus its immediate context, without importing outside doctrine). Never confuse the two.

Surrounding PREVIOUS/NEXT verses are context for the indexed TARGET. They are not additional topical references unless that same reference is itself among the indexed targets.

Root/Strong's data is supporting lexical evidence. Do not reason: dictionary gloss → theological definition → summary. Reason: target verse → immediate context → the word in that sentence → lexical note → observation. Usage in the passage has priority over a gloss.`;

const NEUTRALITY_RULE = `DENOMINATIONAL NEUTRALITY:
This note ships to readers across many traditions. Report what the supplied passages say. Do not settle questions the churches disagree about, and do not assemble the passages into a system of doctrine.

Use the vocabulary of the supplied passages. If a verse says "called", write "called" -- do not upgrade it to "effectual calling" or "election". If a verse says "believed", write "believed", not "justified by faith alone".

Do not frame the summary in terms of these disputes unless the supplied verses themselves use that language: election and predestination, irresistible or prevenient grace, eternal security and perseverance, faith alone versus faith and works, sacramental efficacy, free will versus sovereignty, the order of salvation, cessation of gifts, baptism, church government, or end-times schemes.

Never prescriptive and never second person. No "you must", no "requires", no "in order to be saved". Describe the passages; do not instruct the reader.

Where the supplied passages emphasise different things, say so plainly. Do not harmonise them into one position -- an honest "these passages emphasise X, while others here stress Y" is better than a synthesis that quietly takes a side.`;

const ROLE = `The topic name is the question. The supplied Scripture is the evidence.

Do not explain the theological concept from general knowledge. Examine only the passages below and determine what THESE passages collectively communicate about the topic.`;

function parseArgs(argv) {
  const all = argv.includes('--all');
  const dryRun = argv.includes('--dry-run');
  const i = argv.indexOf('--topic');
  const topic = i >= 0 && argv[i + 1] ? argv[i + 1] : null;
  return { all, topic, dryRun };
}

function estimateTokens(text) {
  return Math.ceil(String(text ?? '').length / 4);
}

function formatRef(bookName, chapter, verse, verseEnd, whole) {
  if (whole) return `${bookName} ${chapter}`;
  if (verseEnd && verseEnd !== verse) return `${bookName} ${chapter}:${verse}-${verseEnd}`;
  return `${bookName} ${chapter}:${verse}`;
}

function isLocalUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function isOllamaLocal(baseUrl) {
  if (!isLocalUrl(baseUrl)) return false;
  try {
    const u = new URL(baseUrl);
    return u.pathname === '/v1' || u.pathname.endsWith('/v1/');
  } catch {
    return false;
  }
}

function ollamaNativeUrl(baseUrl) {
  const u = new URL(baseUrl.replace(/\/$/, ''));
  u.pathname = u.pathname.replace(/\/v1$/, '') || '';
  return `${u.origin}/api/chat`;
}

function stripThink(text) {
  return String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\|?think\|?>[\s\S]*?<\|?\/think\|?>/gi, '')
    .replace(/^[\s\S]*?(?:Thinking Process:|^Thinking:)[\s\S]*?(?=\{)/im, '')
    .trim();
}

function extractJsonText(raw) {
  let s = stripThink(raw);
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  return s;
}

function parseJsonContent(raw, stage) {
  const extracted = extractJsonText(raw);
  try {
    return JSON.parse(extracted);
  } catch (e) {
    // Dump the whole response, not a preview. The failure is always deep in
    // the output -- a truncation or a bad escape thousands of characters in --
    // and the first 800 characters never contain it.
    const dump = path.join(root, "data", `bad-json-${stage.replace(/[^a-z0-9]+/gi, "-")}-${Date.now()}.txt`);
    try {
      fs.mkdirSync(path.dirname(dump), { recursive: true });
      fs.writeFileSync(dump, String(raw ?? ""), "utf8");
    } catch {}
    const m = /position (\d+)/.exec(e.message);
    const at = m ? Number(m[1]) : -1;
    const around = at >= 0 ? String(raw ?? "").slice(Math.max(0, at - 220), at + 220) : "";
    throw new Error(
      `${stage}: JSON parse failed (${e.message}).`
        + `\nFull response written to ${dump} (${String(raw ?? "").length} chars).`
        + (around ? `\n--- around the failure ---\n${around}\n--- end ---` : "")
    );
  }
}

function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v)).filter((s) => s.trim());
}

function validateStage1(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.passages)) {
    throw new Error('Stage 1: expected JSON object with a passages array.');
  }
  if (obj.passages.length === 0) {
    throw new Error('Stage 1: passages array is empty.');
  }
  return obj;
}

function validateStage2(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('Stage 2: expected a JSON object.');
  }
  return obj;
}

function validateStage3(obj) {
  if (!obj || typeof obj !== 'object') {
    throw new Error('Stage 3: expected a JSON object.');
  }
  const summary = String(obj.summary ?? '').trim();
  if (!summary) throw new Error('Stage 3: missing summary string.');
  if (!Array.isArray(obj.supporting_refs)) {
    throw new Error('Stage 3: supporting_refs must be an array.');
  }
  return {
    summary,
    supporting_refs: obj.supporting_refs.map((r) => String(r)),
    confidence: Number(obj.confidence) || 0,
    contested: obj.contested === true || obj.contested === 1,
  };
}

async function callOllamaNative({ model, baseUrl, user, system, numCtx, jsonMode }) {
  const url = ollamaNativeUrl(baseUrl);
  const body = {
    model,
    think: false,
    stream: false,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    options: {
      num_ctx: numCtx,
      temperature: 0.2,
      num_predict: NUM_PREDICT,
    },
  };
  if (jsonMode) body.format = 'json';

  console.log(`   → POST ${url}  (Ollama native, think=false)  prompt ~${estimateTokens(system + user)} tokens`);
  const res = await postJson(url, {
    headers: { 'Content-Type': 'application/json' },
    body,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Ollama HTTP ${res.status}: ${res.text.slice(0, 400)}`);
  }

  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new Error(`Ollama returned non-JSON HTTP body: ${res.text.slice(0, 400)}`);
  }

  const message = json.message ?? {};
  const text = message.content || message.thinking || '';
  if (!String(text).trim()) {
    throw new Error(
      `Ollama returned empty content (done_reason=${json.done_reason ?? 'unknown'}). ` +
        `Try raising STUDY_SUMMARY_NUM_PREDICT (currently ${NUM_PREDICT}).`
    );
  }
  return text;
}

async function callOpenAiCompat({ model, baseUrl, apiKey, user, system, numCtx, jsonMode = true }) {
  const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const body = {
    model,
    temperature: 0.2,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };

  // `options` and `chat_template_kwargs` are Ollama extensions, not part of the
  // OpenAI chat API. Gemini rejects the whole request with HTTP 400 "Unknown
  // name" when they are present, so they only go to a local endpoint.
  if (isOllamaLocal(baseUrl) || isLocalUrl(baseUrl)) {
    body.options = { num_ctx: numCtx, num_predict: NUM_PREDICT };
    body.chat_template_kwargs = { enable_thinking: false };
  }
  if (jsonMode) body.response_format = { type: 'json_object' };

  console.log(`   → POST ${url}  prompt ~${estimateTokens(system + user)} tokens`);
  const res = await postJson(url, { headers, body, timeoutMs: REQUEST_TIMEOUT_MS });

  if (res.status === 400 && jsonMode) {
    if (/response_format|json_object|unknown (field|name)/i.test(res.text)) {
      return callOpenAiCompat({ model, baseUrl, apiKey, user, system, numCtx, jsonMode: false });
    }
    throw new Error(`Model HTTP 400: ${res.text.slice(0, 400)}`);
  }

  if (res.status === 429) {
    const retryAfter = Number(res.headers['retry-after']);
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 60_000;
    throw Object.assign(new Error('rate limited'), { rateLimited: true, waitMs });
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Model HTTP ${res.status}: ${res.text.slice(0, 400)}`);
  }

  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new Error(`Model returned non-JSON HTTP body: ${res.text.slice(0, 400)}`);
  }
  const message = json.choices?.[0]?.message ?? {};
  const text = message.content || message.reasoning || '';
  if (!String(text).trim()) throw new Error('Model returned no content.');
  return text;
}

async function callModel(opts) {
  if (isOllamaLocal(opts.baseUrl)) {
    return callOllamaNative(opts);
  }
  return callOpenAiCompat(opts);
}

async function callJson(opts, stage) {
  let lastErr;
  for (let attempt = 1; ; attempt++) {
    try {
      const raw = await callModel(opts);
      return { raw, parsed: parseJsonContent(raw, stage) };
    } catch (e) {
      if (e.rateLimited && attempt <= MAX_RATE_LIMIT_RETRIES) {
        console.log(`   rate limited — waiting ${Math.round(e.waitMs / 1000)}s (attempt ${attempt})`);
        await sleep(e.waitMs);
        lastErr = e;
        continue;
      }
      // Malformed JSON is intermittent, not deterministic: SALVATION failed
      // one run at 13.8k characters and succeeded the next at 18.9k on the
      // same prompt. One retry turns most of those into a pass instead of
      // losing the topic. A second failure is reported and the topic skipped,
      // never saved as a valid summary.
      if (/JSON parse failed/.test(String(e.message)) && attempt <= MAX_JSON_RETRIES) {
        console.log(`   ${stage}: malformed JSON — retrying (attempt ${attempt})`);
        lastErr = e;
        continue;
      }
      throw e;
    }
  }
}

function assertFitsContext(label, text, numCtx) {
  const tokens = estimateTokens(text);
  const budget = numCtx - OUTPUT_RESERVE_TOKENS;
  if (tokens > budget) {
    throw new Error(
      `${label} estimated ~${tokens} tokens, but the configured context is ${numCtx} ` +
        `(reserve ${OUTPUT_RESERVE_TOKENS} for output, budget ${budget}). ` +
        `Refusing to silently truncate Scripture. Raise STUDY_SUMMARY_NUM_CTX or generate a smaller topic.`
    );
  }
  return tokens;
}

function loadTopicRoots(study, topicId) {
  try {
    return study.prepare(`
      SELECT strongs_number, lemma, transliteration, language, definition, renderings, verse_count, basis
      FROM study_topic_roots WHERE topic_id = ? ORDER BY ordinal
    `).all(topicId).map((r) => {
      let renderings = [];
      try { renderings = JSON.parse(r.renderings); } catch { renderings = []; }
      return {
        strongsNumber: r.strongs_number,
        lemma: r.lemma,
        transliteration: r.transliteration,
        language: r.language,
        definition: r.definition,
        renderings: Array.isArray(renderings) ? renderings : [],
        verseCount: r.verse_count,
        basis: r.basis,
      };
    });
  } catch {
    return [];
  }
}

function formatRootLine(r) {
  const parts = [
    r.strongsNumber,
    r.transliteration,
    r.lemma,
    r.definition,
  ].filter(Boolean);
  const renders = r.renderings?.length ? `renderings: ${r.renderings.slice(0, 8).join(', ')}` : '';
  return [parts.join(' · '), renders].filter(Boolean).join(' — ');
}

function loadTopicPayload(study, bible, name) {
  const topic = study.prepare(`SELECT id, name FROM study_topics WHERE name = ?`).get(name);
  if (!topic) return null;

  const books = new Map(bible.prepare(`SELECT id, name FROM books`).all().map((b) => [b.id, b.name]));
  const entries = study.prepare(
    `SELECT id, label FROM study_topic_entries WHERE topic_id = ? ORDER BY ordinal`
  ).all(topic.id);
  const refs = study.prepare(`
    SELECT book_id, chapter, verse_start, verse_end, is_whole_chapter
    FROM study_topic_refs WHERE topic_id = ? AND is_whole_chapter = 0 AND verse_start IS NOT NULL
    ORDER BY id LIMIT ?
  `).all(topic.id, MAX_INDEXED_REFS);

  const verseStmt = bible.prepare(
    `SELECT text FROM verses WHERE translation='KJV' AND book_id=? AND chapter=? AND verse=?`
  );
  const roots = loadTopicRoots(study, topic.id);
  const rootNumbers = new Set(roots.map((r) => r.strongsNumber));
  const rootByNumber = new Map(roots.map((r) => [r.strongsNumber, r]));

  let verseWordsStmt = null;
  try {
    verseWordsStmt = bible.prepare(`
      SELECT DISTINCT vw.strongs_number AS n
      FROM verses v
      JOIN verse_words vw ON vw.verse_id = v.id
      WHERE v.translation = 'BSB' AND v.book_id = ? AND v.chapter = ? AND v.verse = ?
        AND vw.strongs_number IS NOT NULL
    `);
  } catch {
    verseWordsStmt = null;
  }

  const passages = [];
  let contextVerseCount = 0;

  for (const r of refs) {
    const bookName = books.get(r.book_id) ?? `Book ${r.book_id}`;
    const verse = r.verse_start;
    const targetRow = verseStmt.get(r.book_id, r.chapter, verse);
    if (!targetRow?.text) continue;

    const prevVerse = verse > 1 ? verse - 1 : null;
    const nextVerse = verse + 1;
    const prevRow = prevVerse != null ? verseStmt.get(r.book_id, r.chapter, prevVerse) : null;
    const nextRow = verseStmt.get(r.book_id, r.chapter, nextVerse);
    if (prevRow?.text) contextVerseCount++;
    if (nextRow?.text) contextVerseCount++;

    let lexical = [];
    if (verseWordsStmt && rootNumbers.size) {
      const hits = verseWordsStmt.all(r.book_id, r.chapter, verse);
      lexical = hits
        .map((h) => rootByNumber.get(h.n))
        .filter(Boolean);
    }

    const label = formatRef(bookName, r.chapter, verse, r.verse_end, false);
    passages.push({
      reference: label,
      bookId: r.book_id,
      chapter: r.chapter,
      verse,
      previous: prevRow?.text
        ? { reference: formatRef(bookName, r.chapter, prevVerse, null, false), text: prevRow.text }
        : null,
      target: { reference: label, text: targetRow.text },
      next: nextRow?.text
        ? { reference: formatRef(bookName, r.chapter, nextVerse, null, false), text: nextRow.text }
        : null,
      lexical,
    });
  }

  return {
    id: topic.id,
    name: topic.name,
    facets: entries.map((e) => e.label).filter(Boolean),
    roots,
    passages,
    contextVerseCount,
  };
}

function formatPassageBlock(p) {
  const lines = [`REFERENCE: ${p.reference}`];
  if (p.previous) {
    lines.push(`CONTEXT — PREVIOUS:`);
    lines.push(`${p.previous.reference} ${p.previous.text}`);
  } else {
    lines.push(`CONTEXT — PREVIOUS: (none — start of chapter)`);
  }
  lines.push(`TARGET:`);
  lines.push(`${p.target.reference} ${p.target.text}`);
  if (p.next) {
    lines.push(`CONTEXT — NEXT:`);
    lines.push(`${p.next.reference} ${p.next.text}`);
  } else {
    lines.push(`CONTEXT — NEXT: (none — end of chapter)`);
  }
  if (p.lexical.length) {
    lines.push(`LEXICAL / ROOT INFORMATION (topic roots that occur in this BSB-aligned verse):`);
    for (const r of p.lexical) lines.push(`- ${formatRootLine(r)}`);
  }
  return lines.join('\n');
}

/**
 * Render evidence for a subset of the topic's passages.
 *
 * Topic name and topic-level roots repeat in every batch deliberately: each
 * call must stand alone, and the model cannot judge a passage's relevance to
 * the topic without being told what the topic is.
 */
function formatEvidence(payload, passages = payload.passages) {
  const parts = [
    `TOPIC:\n${payload.name}`,
    ROLE,
    payload.facets.length ? `Nave's facet labels (editorial index, not extra Scripture):\n${payload.facets.slice(0, 20).join('; ')}` : '',
    payload.roots.length
      ? `TOPIC-LEVEL ROOTS (precomputed for this topic; use only where they appear in a passage):\n${payload.roots.map((r) => `- ${formatRootLine(r)}`).join('\n')}`
      : '',
    `INDEXED PASSAGES (${passages.length} of ${payload.passages.length} topic targets in this batch). Previous/next verses are context only.`,
    ...passages.map((p, i) => `--- passage ${i + 1} ---\n${formatPassageBlock(p)}`),
  ];
  return parts.filter(Boolean).join('\n\n');
}

function stage1System() {
  return `${ROLE}

${EVIDENCE_RULE}

${NEUTRALITY_RULE}

Stage 1 — Passage analysis. For EACH supplied TARGET passage, return JSON only:
{
  "passages": [
    {
      "reference": "Book C:V",
      "explicit_observations": ["DIRECTLY STATED by the target verse"],
      "context_observations": ["what PREVIOUS/NEXT contribute as context, not as extra topical proof"],
      "lexical_observations": ["word-in-context notes; omit if no lexical data for this verse"],
      "topic_relevance": "how this TARGET relates to the topic question",
      "inferences": ["REASONABLE INFERENCE, labeled as such"],
      "limitations": ["what this passage does not establish"]
    }
  ]
}
Include one object per indexed TARGET. Do not invent references.`;
}

function stage2System() {
  return `${ROLE}

${EVIDENCE_RULE}

${NEUTRALITY_RULE}

Stage 2 — Cross-passage synthesis. You will receive Stage 1 observations.

Group the passages by what they say, not into a doctrinal framework. Themes should be
phrased in the passages' own terms ("God is called a rock and a deliverer"), not as
system labels ("monergistic salvation", "perseverance of the saints"). Record genuine
differences of emphasis under "tensions" and leave them unresolved -- resolving them is
how a summary silently takes a denominational side.

Return JSON only:
{
  "recurring_themes": [],
  "repeated_concepts": [],
  "relationships": [],
  "distinctions": [],
  "unique_observations": [],
  "tensions": [],
  "strong_conclusions": [{ "claim": "", "supporting_refs": ["Book C:V"] }],
  "weaker_inferences": [{ "claim": "", "supporting_refs": ["Book C:V"] }],
  "unsupported_avoid": ["claims commonly attached to this topic that these passages do not establish"]
}
supporting_refs must be indexed TARGET references only, never PREVIOUS/NEXT context verses unless those verses are themselves targets.`;
}

function stage3System() {
  return `${ROLE}

${EVIDENCE_RULE}

${NEUTRALITY_RULE}

Stage 3 — Final study note. Write 2–5 short sentences a reader can use as a doorway into the verses, not a replacement. Descriptive, not authoritative ("These passages describe…", never "You must…"). Do not adjudicate contested doctrine; if the topic is contested, set contested=true and present what the text says without ruling.

Return JSON only:
{
  "summary": "2–5 short sentences grounded only in the Stage 1/2 evidence",
  "supporting_refs": ["indexed TARGET references that the summary leans on"],
  "confidence": 0.0,
  "contested": false
}
supporting_refs must be a subset of the indexed TARGET labels. Do not list context-only verses.`;
}

function indexedLabels(payload) {
  return new Set(payload.passages.map((p) => p.reference));
}

async function generateOne(payload, cfg) {
  const indexedCount = payload.passages.length;
  const lexicalOnPassages = payload.passages.reduce((n, p) => n + p.lexical.length, 0);

  console.log(`Topic: ${payload.name}`);
  console.log(`Topic ID: ${payload.id}`);
  console.log(`Model: ${cfg.model}`);
  console.log(`Indexed target verses: ${indexedCount}`);
  console.log(`Context verses: ${payload.contextVerseCount}`);
  console.log(`Lexical/root records (topic-level): ${payload.roots.length}`);
  console.log(`Lexical hits on target verses: ${lexicalOnPassages}`);

  // ---- Stage 1: batched passage analysis ----
  const batches = [];
  // 0 (the hosted default) means one call carrying every passage.
  const batchSize = cfg.stage1Batch > 0 ? cfg.stage1Batch : payload.passages.length;
  for (let i = 0; i < payload.passages.length; i += batchSize) {
    batches.push(payload.passages.slice(i, i + batchSize));
  }
  console.log(
    `Stage 1: ${payload.passages.length} targets in ${batches.length} batch(es) ` +
      `of up to ${batchSize}`
  );

  if (cfg.dryRun) {
    let total = 0;
    for (const [i, batch] of batches.entries()) {
      const tokens = assertFitsContext(
        `Stage 1: batch ${i + 1} input`,
        `${stage1System()}
${formatEvidence(payload, batch)}`,
        cfg.numCtx
      );
      total += tokens;
      console.log(
        `  batch ${String(i + 1).padStart(2)}/${batches.length}: ` +
          `${String(batch.length).padStart(2)} passages, ~${tokens} tokens`
      );
    }
    console.log(`Dry run: ${batches.length} Stage 1 call(s), ~${total} input tokens total.`);
    console.log('No model was called and nothing was written to staging.');
    return null;
  }

  const t0 = Date.now();
  const stage1Passages = [];
  const batchStats = [];
  let stage1Tokens = 0;

  for (const [i, batch] of batches.entries()) {
    const label = `Stage 1: batch ${i + 1}/${batches.length}`;
    const user = formatEvidence(payload, batch);
    const tokens = assertFitsContext(`${label} input`, `${stage1System()}
${user}`, cfg.numCtx);
    stage1Tokens += tokens;
    console.log(`${label} — ${batch.length} passages, ~${tokens} tokens`);

    const bt = Date.now();
    const res = await callJson({ ...cfg, user, system: stage1System() }, label);
    const parsed = validateStage1(res.parsed);
    const ms = Date.now() - bt;

    // A batch that analyses fewer passages than it was given has dropped
    // evidence. Report it per batch rather than discovering a short total at
    // the end, when it is no longer obvious which call lost what.
    const returned = parsed.passages.length;
    if (returned !== batch.length) {
      console.warn(
        `${label} returned ${returned} analyses for ${batch.length} passages — ` +
          `checking coverage below.`
      );
    }
    stage1Passages.push(...parsed.passages);
    batchStats.push({ batch: i + 1, passages: batch.length, returned, tokens, ms });
    console.log(`${label} done in ${ms}ms — ${returned} analyses, ${res.raw.length} chars`);

    if (cfg.delayMs > 0 && i < batches.length - 1) await sleep(cfg.delayMs);
  }

  const stage1Parsed = { passages: stage1Passages };
  const stage1Ms = Date.now() - t0;

  // Every indexed target must come back analysed. Silently shipping a summary
  // built on two-thirds of the evidence is exactly the failure this pipeline
  // exists to avoid.
  const analysed = new Set(
    stage1Passages.map((x) => String(x.reference ?? '').trim()).filter(Boolean)
  );
  const missing = [...indexedLabels(payload)].filter((ref) => !analysed.has(ref));
  if (missing.length) {
    throw new Error(
      `Stage 1 did not analyse ${missing.length} of ${payload.passages.length} indexed ` +
        `targets: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''}. ` +
        `Refusing to synthesise from partial evidence. Lower STUDY_SUMMARY_STAGE1_BATCH ` +
        `(currently ${batchSize}) and retry.`
    );
  }

  console.log(
    `Stage 1 complete: ${stage1Passages.length} passage analyses in ${stage1Ms}ms ` +
      `(~${stage1Tokens} input tokens across ${batches.length} call(s))`
  );

  console.log('Stage 2 starting — cross-passage synthesis');
  const stage2User = [
    `TOPIC: ${payload.name}`,
    `Indexed TARGET labels: ${[...indexedLabels(payload)].join(', ')}`,
    `Stage 1 observations (JSON):`,
    JSON.stringify(stage1Parsed),
  ].join('\n\n');
  const stage2Tokens = assertFitsContext('Stage 2 input', `${stage2System()}\n${stage2User}`, cfg.numCtx);
  console.log(`Estimated Stage 2 input tokens: ${stage2Tokens}`);

  const t1 = Date.now();
  const s2 = await callJson({ ...cfg, user: stage2User, system: stage2System() }, 'Stage 2');
  const stage2Parsed = validateStage2(s2.parsed);
  const stage2Ms = Date.now() - t1;
  console.log(`Stage 2 duration: ${stage2Ms}ms  validation: ok  output chars: ${s2.raw.length}`);

  console.log('Stage 3 starting — final summary');

  const stage3User = [
    `TOPIC: ${payload.name}`,
    `Indexed TARGET labels (the only legal supporting_refs): ${[...indexedLabels(payload)].join(', ')}`,
    `Stage 2 synthesis (JSON):`,
    JSON.stringify(stage2Parsed),
  ].join('\n\n');
  const stage3Tokens = assertFitsContext('Stage 3 input', `${stage3System()}\n${stage3User}`, cfg.numCtx);
  console.log(`Estimated Stage 3 input tokens: ${stage3Tokens}`);

  const t2 = Date.now();
  const s3 = await callJson({ ...cfg, user: stage3User, system: stage3System() }, 'Stage 3');
  const stage3Parsed = validateStage3(s3.parsed);
  const stage3Ms = Date.now() - t2;
  console.log(`Stage 3 duration: ${stage3Ms}ms  validation: ok  output chars: ${s3.raw.length}`);

  const allowed = indexedLabels(payload);
  const refs = stage3Parsed.supporting_refs.filter((r) => allowed.has(r));
  const contested = CONTESTED_NAMES.has(payload.name) || stage3Parsed.contested;

  const totalMs = Date.now() - (t0);
  console.log(`Total duration: ${totalMs}ms`);

  return {
    final: {
      summary: stage3Parsed.summary,
      supporting_refs: refs,
      confidence: stage3Parsed.confidence,
      contested,
    },
    debug: {
      topic: payload.name,
      topicId: payload.id,
      model: cfg.model,
      indexedTargets: indexedCount,
      contextVerses: payload.contextVerseCount,
      topicRoots: payload.roots.length,
      lexicalHits: lexicalOnPassages,
      estimatedStage1Tokens: stage1Tokens,
      stage1BatchSize: batchSize,
      stage1Batches: batchStats,
      stage1Ms,
      stage2Ms,
      stage3Ms,
      totalMs,
      evidenceSample: payload.passages.slice(0, 3).map(formatPassageBlock),
      stage1: stage1Parsed,
      stage2: stage2Parsed,
      stage3: { ...stage3Parsed, supporting_refs: refs, contested },
    },
  };
}

async function main() {
  const { all, topic: topicArg, dryRun } = parseArgs(process.argv.slice(2));
  const apiKey = (
    process.env.STUDY_SUMMARY_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  )
    .trim()
    .replace(/^<|>$/g, '');
  const model = process.env.STUDY_SUMMARY_MODEL || DEFAULT_MODEL;
  const baseUrl = process.env.STUDY_SUMMARY_BASE_URL || DEFAULT_BASE_URL;
  const numCtx = NUM_CTX;

  const tuning = resolveTuning(baseUrl);

  if (!apiKey && !tuning.local) {
    console.log('No API key found and the endpoint is not local. Staging unchanged.\n');
    console.log('Put STUDY_SUMMARY_API_KEY in .env (never on the command line).');
    console.log('To run locally instead: STUDY_SUMMARY_BASE_URL=http://localhost:11434/v1');
    return;
  }

  console.log(`Model: ${model}`);
  console.log(`Endpoint: ${baseUrl}${tuning.local ? ' (local)' : ''}`);
  console.log(`num_ctx: ${numCtx}`);
  console.log(`prompt_version: ${PROMPT_VERSION}`);
  console.log(`request delay: ${tuning.delayMs}ms`);
  console.log(
    `Stage 1 batching: ${tuning.stage1Batch > 0 ? `${tuning.stage1Batch} passages per call` : 'off (single call)'}\n`
  );

  if (!fs.existsSync(studyDbPath) || !fs.existsSync(bibleDbPath)) {
    throw new Error('Need assets/bible/study.db and bible.db. Run npm run build:study first.');
  }

  const study = new Database(studyDbPath, { readonly: true });
  const bible = new Database(bibleDbPath, { readonly: true });
  const staging = openStagingDb();

  const names = topicArg
    ? [topicArg]
    : all
      ? study.prepare(`SELECT name FROM study_topics WHERE ref_count > 0 ORDER BY ref_count DESC`).all().map((r) => r.name)
      : FEATURED_TOPICS;

  const insert = staging.prepare(`
    INSERT INTO study_topic_summaries
      (topic_id, topic_name, facet_id, summary, supporting_refs, origin, model, prompt_version,
       confidence, contested, review_status)
    VALUES (?, ?, NULL, ?, ?, 'ai_summary', ?, ?, ?, ?, 'pending')
  `);

  const hasRow = staging.prepare(
    `SELECT 1 AS ok FROM study_topic_summaries WHERE topic_id = ? AND prompt_version = ? AND facet_id IS NULL`
  );

  const cfg = { model, baseUrl, apiKey: apiKey || undefined, numCtx, dryRun, ...tuning };

  let billed = 0;
  let cached = 0;
  const failed = [];
  let lastDebug = null;

  for (const name of names) {
    const payload = loadTopicPayload(study, bible, name);
    if (!payload || payload.passages.length === 0) {
      console.warn(`Skip ${name}: no verses`);
      continue;
    }
    if (hasRow.get(payload.id, PROMPT_VERSION)) {
      cached++;
      console.log(`Cached (already have ${PROMPT_VERSION}): ${name}`);
      continue;
    }

    console.log(`\n=== ${name} ===`);
    let result;
    try {
      result = await generateOne(payload, cfg);
    } catch (err) {
      // A malformed response for one topic should cost that topic, not the
      // other eighteen. Nothing is staged for it, so a re-run picks it up.
      failed.push({ name, reason: String(err.message ?? err).split(`\n`)[0] });
      console.error(`FAILED ${name}: ${err.message ?? err}`);
      if (cfg.delayMs > 0) await sleep(cfg.delayMs);
      continue;
    }
    // Dry run: the batch plan was printed, nothing was generated or staged.
    if (!result) continue;
    lastDebug = {
      ...result.debug,
      stagingPath: STAGING_PATH,
    };

    insert.run(
      payload.id,
      payload.name,
      result.final.summary,
      JSON.stringify(result.final.supporting_refs),
      model,
      PROMPT_VERSION,
      result.final.confidence,
      result.final.contested ? 1 : 0
    );
    billed++;
    console.log(`Stored pending draft for ${name} in ${STAGING_PATH}`);
    if (tuning.delayMs > 0) await sleep(tuning.delayMs);
  }

  if (lastDebug) {
    fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
    fs.writeFileSync(lastRunPath, JSON.stringify(lastDebug, null, 2));
    console.log(`Wrote ${lastRunPath}`);
  }

  staging.close();
  study.close();
  bible.close();
  console.log(`\nBilled: ${billed}. Cached (unchanged prompt_version): ${cached}. Failed: ${failed.length}.`);
  for (const f of failed) console.log(`  FAILED ${f.name}: ${f.reason}`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
