import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { createStore } from "./store.js";
import { title, chapters, exercises, presetPolls, overlayHint, checkAnswer } from "./course.js";

const SID = /^[a-z0-9-]{1,32}$/;
const PID = /^[a-f0-9]{8,32}$/;
const NB = /^[a-z0-9-]{1,64}$/;
const clip = (s, n) => String(s ?? "").trim().slice(0, n);
const now = () => Date.now();
const newId = () => Math.random().toString(16).slice(2, 10);
const digest = (s) => createHash("sha256").update(String(s)).digest();
const DEFAULT_SETTINGS = { questions: "open", paused: false };
const QUESTION_MODES = ["open", "moderated", "closed"];
// What the OBS overlay (/o/<session>) shows. The presenter sets it on the presenter page.
const DEFAULT_OVERLAY = { shown: true, item: "", timer: true, poll: "question", numbers: "count", link: false, voters: true };
const OVERLAY_POLL = ["hide", "question", "results"];
const OVERLAY_NUMBERS = ["count", "percent", "none"];
const MAX_QUESTIONS = 300;

// Per participant and action, per server instance. Enough to stop a script or a stuck key,
// not meant as protection against a distributed attack.
const LIMITS = { ask: [4, 60_000], progress: [120, 60_000], answer: [30, 60_000], vote: [30, 60_000], upvote: [60, 60_000], stuck: [20, 60_000], presence: [20, 60_000] };

export function createApp({
  store = createStore(),
  presenterKey = process.env.PRESENTER_KEY || "",
  production = !!process.env.VERCEL || process.env.NODE_ENV === "production",
  sessions = (process.env.SESSIONS || "").split(",").map((s) => s.trim()).filter(Boolean),
  cacheMs = 3000,
} = {}) {
  const app = new Hono().basePath("/api");
  app.use("*", cors({ origin: "*", allowHeaders: ["Content-Type"], allowMethods: ["GET", "POST"] }));
  app.use("*", bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: "The request is too large." }, 413) }));

  // Without a key, local development uses "dev". In production, a short or missing key
  // disables the presenter view instead of falling back to a guessable one.
  const key = presenterKey || (production ? "" : "dev");
  const keyOk = key.length >= (production ? 16 : 3);
  const keyDigest = digest(key);

  const hits = new Map();
  function limited(action, pid) {
    const [max, windowMs] = LIMITS[action];
    const k = `${action}|${pid}`;
    const list = (hits.get(k) || []).filter((t) => now() - t < windowMs);
    list.push(now());
    hits.set(k, list);
    if (hits.size > 50_000) hits.clear();
    return list.length > max;
  }

  const cache = new Map();
  // Requests that arrive during a running read share it. A burst of requests then costs one read of 8 commands.
  function publicState(sid) {
    const hit = cache.get(sid);
    if (hit && now() - hit.at < cacheMs) return hit.state;
    const state = readState(sid);
    cache.set(sid, { at: now(), state });
    state.catch(() => { if (cache.get(sid)?.state === state) cache.delete(sid); });
    return state;
  }
  async function readState(sid) {
    const [poll, block, questions, qvotes, votes, settings, hidden, overlay] = await Promise.all([
      store.get(`poll:${sid}`), store.get(`block:${sid}`), store.hgetall(`q:${sid}`),
      store.hgetall(`qv:${sid}`), store.hgetall(`pv:${sid}`), store.get(`cfg:${sid}`), store.hgetall(`hide:${sid}`),
      store.get(`ov:${sid}`),
    ]);
    return { poll, block, questions, qvotes, votes, settings: { ...DEFAULT_SETTINGS, ...settings }, hidden,
      overlay: { ...DEFAULT_OVERLAY, ...overlay } };
  }
  const invalidate = (sid) => cache.delete(sid);

  function pollView(state, pid, withResults) {
    const { poll, votes, hidden } = state;
    if (!poll) return null;
    const counts = poll.options.map(() => 0);
    let mine = null;
    for (const [field, option] of Object.entries(votes)) {
      const [pollId, voter] = field.split("|");
      if (pollId !== poll.id) continue;
      if (voter === pid) mine = option;
      if (hidden[voter]) continue;
      if (option >= 0 && option < counts.length) counts[option] += 1;
    }
    const showResults = withResults || poll.reveal;
    return { id: poll.id, text: poll.text, options: poll.options, open: poll.open, mine,
      counts: showResults ? counts : null, total: counts.reduce((a, b) => a + b, 0) };
  }

  // Participants see approved questions of visible participants, and their own.
  // The presenter sees everything, with the state of each question.
  function questionsView(state, pid, presenter = false) {
    const votes = {};
    const mine = new Set();
    for (const field of Object.keys(state.qvotes)) {
      const [qid, voter] = field.split("|");
      if (state.hidden[voter]) continue;
      votes[qid] = (votes[qid] || 0) + 1;
      if (voter === pid) mine.add(qid);
    }
    return Object.values(state.questions)
      .filter((q) => presenter || q.pid === pid || (q.approved !== false && !state.hidden[q.pid]))
      .map((q) => ({ id: q.id, text: q.text, name: q.name || null, t: q.t, answered: !!q.answered,
        pending: q.approved === false, votes: votes[q.id] || 0, voted: mine.has(q.id), own: q.pid === pid,
        ...(presenter ? { pid: q.pid, hidden: !!state.hidden[q.pid] } : {}) }))
      .sort((a, b) => a.answered - b.answered || b.votes - a.votes || a.t - b.t);
  }

  async function body(c) {
    try {
      const data = await c.req.json();
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch { return {}; }
  }
  const knownSession = (sid) => SID.test(sid || "") && (!sessions.length || sessions.includes(sid));
  function participant(c, data) {
    const sid = data.sid ?? c.req.query("sid");
    const pid = data.pid ?? c.req.query("pid");
    if (!knownSession(sid) || !PID.test(pid || "")) return null;
    return { sid, pid };
  }
  const bad = (c, message = "Invalid request.") => c.json({ error: message }, 400);
  const slow = (c) => c.json({ error: "Too many requests. Wait a minute." }, 429);

  // Participant side

  app.get("/live", async (c) => {
    const who = participant(c, {});
    if (!who) return bad(c);
    const state = await publicState(who.sid);
    const { questions, paused } = state.settings;
    if (paused) return c.json({ paused: true, questionMode: questions, poll: null, questions: [], block: null, serverTime: now() });
    return c.json({ paused: false, title, questionMode: questions, poll: pollView(state, who.pid, false),
      questions: questions === "closed" ? [] : questionsView(state, who.pid), block: state.block, serverTime: now() });
  });

  // Everyone in the call sees the overlay. It only gets what the presenter chose to show.
  app.get("/overlay", async (c) => {
    const sid = c.req.query("sid");
    if (!knownSession(sid)) return bad(c);
    c.header("Cache-Control", "no-store");
    const state = await publicState(sid);
    const o = state.overlay;
    if (!o.shown) return c.json({ shown: false, serverTime: now() });
    const view = pollView(state, null, true);
    let poll = null;
    if (view && o.poll === "results") {
      poll = { text: view.text, options: view.options, counts: view.counts, total: o.voters ? view.total : null };
    } else if (view && o.poll === "question" && view.open && !state.settings.paused) {
      poll = { text: view.text, total: o.voters ? view.total : null };
    }
    return c.json({ shown: true, item: o.item || null, block: o.timer ? state.block : null, poll, numbers: o.numbers,
      link: o.link ? `${new URL(c.req.url).host}/s/${sid}` : null, hint: overlayHint, serverTime: now() });
  });

  // Outside the configured sessions, notebooks stay silent and load nothing else.
  app.get("/active", (c) => c.json({ active: knownSession(c.req.query("sid")) && sessions.length > 0, title }));

  app.get("/exercises/:nb", (c) => {
    const nb = exercises[c.req.param("nb")] || {};
    return c.json(Object.fromEntries(Object.entries(nb).map(([n, e]) => [n, { title: e.title, prompt: e.prompt, unit: e.unit || null, check: !!e.accept, bonus: !!e.bonus }])));
  });

  app.post("/progress", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    if (!who || !NB.test(data.nb || "")) return bad(c);
    if (limited("progress", who.pid)) return slow(c);
    const ran = Array.isArray(data.ran) ? data.ran.filter(Number.isInteger).slice(0, 500) : [];
    await store.hsetnx(`f:${who.sid}`, who.pid, now());
    await store.hset(`p:${who.sid}`, `${who.pid}|${data.nb}`, {
      pid: who.pid, nb: data.nb, name: clip(data.name, 40), total: Math.min(Number(data.total) || 0, 500), ran,
      cell: Number.isInteger(data.cell) ? data.cell : null,
      exercises: Array.isArray(data.exercises)
        ? data.exercises.filter((e) => Number.isInteger(e?.n) && Number.isInteger(e?.cell)).slice(0, 50).map(({ n, cell }) => ({ n, cell }))
        : [],
      error: data.error ? clip(data.error, 60) : null, t: now(),
    });
    return c.json({ ok: true });
  });

  // Sent by the notebook widgets and the session page while their tab is visible.
  app.post("/presence", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    if (!who) return bad(c);
    if (limited("presence", who.pid)) return slow(c);
    await store.hsetnx(`f:${who.sid}`, who.pid, now());
    await store.hset(`o:${who.sid}`, who.pid, { nb: clip(data.nb, 64) || "web", name: clip(data.name, 40), t: now() });
    return c.json({ ok: true });
  });

  app.post("/answer", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    const exercise = exercises[data.nb]?.[data.ex];
    if (!who || !exercise) return bad(c);
    if (limited("answer", who.pid)) return slow(c);
    const field = `${who.pid}|${data.nb}|${data.ex}`;
    const all = await store.hgetall(`x:${who.sid}`);
    const previous = all[field];
    const result = exercise.accept ? checkAnswer(exercise, data.value) : { ok: true, message: "Marked as done." };
    const solved = previous?.ok || result.ok;
    await store.hset(`x:${who.sid}`, field, { ok: solved, tries: (previous?.tries || 0) + 1, t: now() });
    if (result.ok) await store.hdel(`h:${who.sid}`, who.pid);
    const others = Object.entries(all).filter(([f, v]) => v.ok && f.endsWith(`|${data.nb}|${data.ex}`) && !f.startsWith(who.pid)).length;
    return c.json({ ...result, solvedBy: others });
  });

  app.post("/stuck", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    if (!who) return bad(c);
    if (limited("stuck", who.pid)) return slow(c);
    if (data.stuck) await store.hset(`h:${who.sid}`, who.pid, { nb: clip(data.nb, 64), ex: Number.isInteger(data.ex) ? data.ex : null, name: clip(data.name, 40), t: now() });
    else await store.hdel(`h:${who.sid}`, who.pid);
    return c.json({ ok: true });
  });

  app.post("/vote", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    if (!who) return bad(c);
    if (limited("vote", who.pid)) return slow(c);
    const state = await publicState(who.sid);
    const poll = await store.get(`poll:${who.sid}`);
    if (state.settings.paused || !poll || poll.id !== data.poll || !poll.open) return c.json({ error: "This poll is closed." }, 409);
    if (!Number.isInteger(data.option) || data.option < 0 || data.option >= poll.options.length) return bad(c);
    await store.hset(`pv:${who.sid}`, `${poll.id}|${who.pid}`, data.option);
    invalidate(who.sid);
    return c.json({ ok: true });
  });

  app.post("/ask", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    const text = clip(data.text, 500);
    if (!who || !text) return bad(c, "Write a question first.");
    const state = await publicState(who.sid);
    const mode = state.settings.questions;
    if (state.settings.paused || mode === "closed") return c.json({ error: "Questions are closed right now." }, 409);
    if (limited("ask", who.pid)) return slow(c);
    if (Object.keys(state.questions).length >= MAX_QUESTIONS) return c.json({ error: "The question list is full." }, 409);
    const q = { id: newId(), text, pid: who.pid, name: clip(data.name, 40), t: now(), answered: false, approved: mode !== "moderated" };
    await store.hset(`q:${who.sid}`, q.id, q);
    invalidate(who.sid);
    return c.json({ ok: true, id: q.id, pending: !q.approved });
  });

  app.post("/upvote", async (c) => {
    const data = await body(c);
    const who = participant(c, data);
    if (!who || !/^[a-f0-9]{1,16}$/.test(data.qid || "")) return bad(c);
    if (limited("upvote", who.pid)) return slow(c);
    const field = `${data.qid}|${who.pid}`;
    if (data.up === false) await store.hdel(`qv:${who.sid}`, field);
    else await store.hset(`qv:${who.sid}`, field, 1);
    invalidate(who.sid);
    return c.json({ ok: true });
  });

  // Presenter side: the key only in a header, so that it does not end up in request logs.

  const presenter = async (c, next) => {
    if (!keyOk) return c.json({ error: "The presenter view is off: set PRESENTER_KEY to at least 16 characters." }, 503);
    const given = c.req.header("x-presenter-key") || "";
    if (!timingSafeEqual(digest(given), keyDigest)) return c.json({ error: "Wrong presenter key." }, 401);
    if (!SID.test(c.req.param("sid") || "")) return bad(c);
    await next();
  };
  app.use("/present/*", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); });

  app.get("/present/:sid", presenter, async (c) => {
    const sid = c.req.param("sid");
    invalidate(sid);
    const [state, progress, solved, stuck, presence, first] = await Promise.all([
      publicState(sid), store.hgetall(`p:${sid}`), store.hgetall(`x:${sid}`), store.hgetall(`h:${sid}`),
      store.hgetall(`o:${sid}`), store.hgetall(`f:${sid}`),
    ]);
    const titles = Object.fromEntries(Object.entries(exercises).map(([nb, list]) =>
      [nb, Object.fromEntries(Object.entries(list).map(([n, e]) => [n, e.title]))]));
    const bonus = Object.fromEntries(Object.entries(exercises).map(([nb, list]) =>
      [nb, Object.keys(list).filter((n) => list[n].bonus).map(Number)]));
    return c.json({
      poll: pollView(state, null, true), questions: questionsView(state, null, true), block: state.block,
      title, settings: state.settings, overlay: state.overlay, hidden: state.hidden, known: !sessions.length || sessions.includes(sid), storage: store.kind,
      progress: Object.values(progress), solved, stuck, presence, first, exercises: titles, bonus, chapters, presets: presetPolls, serverTime: now(),
    });
  });

  app.put("/present/:sid/settings", presenter, async (c) => {
    const sid = c.req.param("sid");
    const data = await body(c);
    const current = { ...DEFAULT_SETTINGS, ...(await store.get(`cfg:${sid}`)) };
    if (QUESTION_MODES.includes(data.questions)) current.questions = data.questions;
    if (typeof data.paused === "boolean") current.paused = data.paused;
    await store.set(`cfg:${sid}`, current);
    invalidate(sid);
    return c.json({ ok: true, settings: current });
  });

  app.put("/present/:sid/overlay", presenter, async (c) => {
    const sid = c.req.param("sid");
    const data = await body(c);
    const current = { ...DEFAULT_OVERLAY, ...(await store.get(`ov:${sid}`)) };
    for (const flag of ["shown", "timer", "link", "voters"]) if (typeof data[flag] === "boolean") current[flag] = data[flag];
    if (typeof data.item === "string") current.item = clip(data.item, 80);
    if (OVERLAY_POLL.includes(data.poll)) current.poll = data.poll;
    if (OVERLAY_NUMBERS.includes(data.numbers)) current.numbers = data.numbers;
    await store.set(`ov:${sid}`, current);
    invalidate(sid);
    return c.json({ ok: true, overlay: current });
  });

  app.put("/present/:sid/hidden/:pid", presenter, async (c) => {
    const sid = c.req.param("sid"), pid = c.req.param("pid");
    if (!PID.test(pid)) return bad(c);
    const data = await body(c);
    if (data.hidden === false) await store.hdel(`hide:${sid}`, pid);
    else await store.hset(`hide:${sid}`, pid, { t: now(), name: clip(data.name, 40) });
    await store.hdel(`h:${sid}`, pid);
    invalidate(sid);
    return c.json({ ok: true });
  });

  const RESET = {
    progress: ["p", "x", "h", "o", "f"],
    questions: ["q", "qv"],
    poll: ["poll", "pv", "block"],
  };
  app.post("/present/:sid/reset", presenter, async (c) => {
    const sid = c.req.param("sid");
    const data = await body(c);
    if (data.confirm !== sid) return bad(c, "Type the session name to confirm.");
    const scope = data.scope === "all" ? [...RESET.progress, ...RESET.questions, ...RESET.poll, "hide", "cfg", "ov"] : RESET[data.scope];
    if (!scope) return bad(c, "Unknown scope.");
    await Promise.all(scope.map((prefix) => store.del(`${prefix}:${sid}`)));
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.post("/present/:sid/poll", presenter, async (c) => {
    const sid = c.req.param("sid");
    const data = await body(c);
    const options = (data.options || []).map((o) => clip(o, 80)).filter(Boolean).slice(0, 8);
    const text = clip(data.text, 200);
    if (!text || options.length < 2) return bad(c, "A poll needs a question and at least two options.");
    await store.set(`poll:${sid}`, { id: newId(), text, options, open: true, reveal: false, t: now() });
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.patch("/present/:sid/poll", presenter, async (c) => {
    const sid = c.req.param("sid");
    const data = await body(c);
    const poll = await store.get(`poll:${sid}`);
    if (!poll) return bad(c, "There is no poll.");
    if (typeof data.open === "boolean") poll.open = data.open;
    if (typeof data.reveal === "boolean") poll.reveal = data.reveal;
    await store.set(`poll:${sid}`, poll);
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.delete("/present/:sid/poll", presenter, async (c) => {
    const sid = c.req.param("sid");
    await store.del(`poll:${sid}`);
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.put("/present/:sid/block", presenter, async (c) => {
    const sid = c.req.param("sid");
    const data = await body(c);
    const minutes = Math.min(Number(data.minutes) || 0, 240);
    // Extending a running block keeps its start. The overlay uses it for the share of the time left.
    const running = await store.get(`block:${sid}`);
    const from = running?.from && running.until > now() ? running.from : now();
    if (minutes <= 0) await store.del(`block:${sid}`);
    else await store.set(`block:${sid}`, { label: clip(data.label, 80) || "Exercise time", from, until: now() + minutes * 60_000 });
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.patch("/present/:sid/questions/:qid", presenter, async (c) => {
    const sid = c.req.param("sid");
    const q = (await store.hgetall(`q:${sid}`))[c.req.param("qid")];
    if (!q) return bad(c, "This question does not exist.");
    const data = await body(c);
    if (typeof data.answered === "boolean") q.answered = data.answered;
    if (typeof data.approved === "boolean") q.approved = data.approved;
    await store.hset(`q:${sid}`, q.id, q);
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.delete("/present/:sid/questions/:qid", presenter, async (c) => {
    const sid = c.req.param("sid");
    await store.hdel(`q:${sid}`, c.req.param("qid"));
    invalidate(sid);
    return c.json({ ok: true });
  });

  app.delete("/present/:sid/stuck/:pid", presenter, async (c) => {
    await store.hdel(`h:${c.req.param("sid")}`, c.req.param("pid"));
    return c.json({ ok: true });
  });

  return app;
}
