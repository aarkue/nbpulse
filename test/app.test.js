import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { parseNumber } from "../src/course.js";

const sid = "test", pid = "0123456789abcdef";
const json = (method, body, headers = {}) => ({ method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("parses answers as people type them", () => {
  assert.equal(parseNumber("27.2%"), 27.2);
  assert.equal(parseNumber("8,130"), 8130);
  assert.equal(parseNumber("0,239"), 0.239);
  assert.equal(parseNumber("31 days"), 31);
  assert.equal(parseNumber("about 30"), null);
});

test("checks answers and counts other solvers", async () => {
  const app = createApp({ cacheMs: 0 });
  let r = await (await app.request("/api/answer", json("POST", { sid, pid, nb: "1-event-data", ex: 1, value: "0.27" }))).json();
  assert.equal(r.ok, true);
  r = await (await app.request("/api/answer", json("POST", { sid, pid: "fedcba9876543210", nb: "1-event-data", ex: 1, value: "50" }))).json();
  assert.equal(r.ok, false);
  r = await (await app.request("/api/answer", json("POST", { sid, pid: "fedcba9876543210", nb: "1-event-data", ex: 1, value: "27%" }))).json();
  assert.deepEqual([r.ok, r.solvedBy], [true, 1]);
});

test("runs a poll and keeps one vote per participant", async () => {
  const app = createApp({ cacheMs: 0 });
  const key = { "x-presenter-key": "dev" };
  assert.equal((await app.request(`/api/present/${sid}`)).status, 401);
  await app.request(`/api/present/${sid}/poll`, json("POST", { text: "Pace?", options: ["Fast", "OK"] }, key));
  const poll = (await (await app.request(`/api/live?sid=${sid}&pid=${pid}`)).json()).poll;
  assert.equal(poll.counts, null);
  await app.request("/api/vote", json("POST", { sid, pid, poll: poll.id, option: 0 }));
  await app.request("/api/vote", json("POST", { sid, pid, poll: poll.id, option: 1 }));
  const state = await (await app.request(`/api/present/${sid}`, { headers: key })).json();
  assert.deepEqual(state.poll.counts, [0, 1]);
  await app.request(`/api/present/${sid}/poll`, json("PATCH", { open: false }, key));
  assert.equal((await app.request("/api/vote", json("POST", { sid, pid, poll: poll.id, option: 0 }))).status, 409);
});

test("sorts questions by votes", async () => {
  const app = createApp({ cacheMs: 0 });
  const a = await (await app.request("/api/ask", json("POST", { sid, pid, text: "First" }))).json();
  const b = await (await app.request("/api/ask", json("POST", { sid, pid, text: "Second" }))).json();
  await app.request("/api/upvote", json("POST", { sid, pid: "fedcba9876543210", qid: b.id }));
  const qs = (await (await app.request(`/api/live?sid=${sid}&pid=${pid}`)).json()).questions;
  assert.deepEqual(qs.map((q) => q.id), [b.id, a.id]);
});

test("hides participants, moderates questions and resets", async () => {
  const app = createApp({ cacheMs: 0 });
  const key = { "x-presenter-key": "dev" };
  const other = "fedcba9876543210";
  await app.request(`/api/present/${sid}/settings`, json("PUT", { questions: "moderated" }, key));
  const q = await (await app.request("/api/ask", json("POST", { sid, pid, text: "Pending?" }))).json();
  assert.equal(q.pending, true);
  let seen = (await (await app.request(`/api/live?sid=${sid}&pid=${other}`)).json()).questions;
  assert.equal(seen.length, 0);
  assert.equal((await (await app.request(`/api/live?sid=${sid}&pid=${pid}`)).json()).questions.length, 1);
  await app.request(`/api/present/${sid}/questions/${q.id}`, json("PATCH", { approved: true }, key));
  assert.equal((await (await app.request(`/api/live?sid=${sid}&pid=${other}`)).json()).questions.length, 1);
  await app.request(`/api/present/${sid}/hidden/${pid}`, json("PUT", { hidden: true }, key));
  assert.equal((await (await app.request(`/api/live?sid=${sid}&pid=${other}`)).json()).questions.length, 0);
  await app.request(`/api/present/${sid}/settings`, json("PUT", { questions: "closed" }, key));
  assert.equal((await app.request("/api/ask", json("POST", { sid, pid: other, text: "Closed?" }))).status, 409);
  assert.equal((await app.request(`/api/present/${sid}/reset`, json("POST", { scope: "all", confirm: "wrong" }, key))).status, 400);
  await app.request(`/api/present/${sid}/reset`, json("POST", { scope: "all", confirm: sid }, key));
  const state = await (await app.request(`/api/present/${sid}`, { headers: key })).json();
  assert.deepEqual([state.questions.length, Object.keys(state.hidden).length, state.settings.questions], [0, 0, "open"]);
});

test("refuses the presenter view without a strong key in production", async () => {
  const weak = createApp({ production: true, presenterKey: "short" });
  assert.equal((await weak.request(`/api/present/${sid}`, { headers: { "x-presenter-key": "short" } })).status, 503);
  const strong = createApp({ production: true, presenterKey: "a-long-enough-secret" });
  assert.equal((await strong.request(`/api/present/${sid}`, { headers: { "x-presenter-key": "dev" } })).status, 401);
  assert.equal((await strong.request(`/api/present/${sid}?key=a-long-enough-secret`)).status, 401);
  assert.equal((await strong.request(`/api/present/${sid}`, { headers: { "x-presenter-key": "a-long-enough-secret" } })).status, 200);
});

test("accepts only configured sessions and limits questions", async () => {
  const app = createApp({ cacheMs: 0, sessions: ["nhr26"] });
  assert.equal((await app.request(`/api/live?sid=other&pid=${pid}`)).status, 400);
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await app.request("/api/ask", json("POST", { sid: "nhr26", pid, text: `Q${i}` }))).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 429, 429]);
});

test("reads Upstash hashes in both reply shapes", async () => {
  const { redisStore } = await import("../src/store.js");
  const fake = (reply) => ({ hgetall: async () => reply });
  assert.deepEqual(await redisStore(fake(["a", '{"x":1}', "b", "2"])).hgetall("k"), { a: { x: 1 }, b: 2 });
  assert.deepEqual(await redisStore(fake({ a: '{"x":1}' })).hgetall("k"), { a: { x: 1 } });
  assert.deepEqual(await redisStore(fake(null)).hgetall("k"), {});
});

test("reports whether a session is active", async () => {
  const app = createApp({ sessions: ["nhr26"] });
  assert.equal((await (await app.request("/api/active?sid=nhr26")).json()).active, true);
  assert.equal((await (await app.request("/api/active?sid=old")).json()).active, false);
  assert.equal((await (await createApp({}).request("/api/active?sid=nhr26")).json()).active, false);
});

test("the overlay shows only what the presenter chose", async () => {
  const app = createApp({ cacheMs: 0 });
  const key = { "x-presenter-key": "dev" };
  const overlay = async () => (await app.request(`/api/overlay?sid=${sid}`)).json();
  assert.equal((await app.request(`/api/present/${sid}/overlay`, json("PUT", { poll: "results" }))).status, 401);
  await app.request(`/api/present/${sid}/poll`, json("POST", { text: "Pace?", options: ["Fast", "OK"] }, key));
  const poll = (await (await app.request(`/api/live?sid=${sid}&pid=${pid}`)).json()).poll;
  await app.request("/api/vote", json("POST", { sid, pid, poll: poll.id, option: 1 }));
  let o = await overlay();
  assert.deepEqual(o.poll, { text: "Pace?", total: 1 });
  await app.request(`/api/present/${sid}/overlay`, json("PUT", { poll: "results", voters: false, item: "Chapter 1" }, key));
  o = await overlay();
  assert.deepEqual([o.item, o.poll.counts, o.poll.total], ["Chapter 1", [0, 1], null]);
  await app.request(`/api/present/${sid}/block`, json("PUT", { minutes: 10 }, key));
  const from = (await overlay()).block.from;
  await app.request(`/api/present/${sid}/block`, json("PUT", { minutes: 20 }, key));
  assert.equal((await overlay()).block.from, from);
  await app.request(`/api/present/${sid}/overlay`, json("PUT", { shown: false }, key));
  assert.deepEqual(Object.keys(await overlay()), ["shown", "serverTime"]);
  await app.request(`/api/present/${sid}/reset`, json("POST", { scope: "all", confirm: sid }, key));
  assert.equal((await overlay()).shown, true);
});

test("requests share one state read, and a null body is a bad request", async () => {
  const { createStore } = await import("../src/store.js");
  const inner = createStore();
  let gets = 0;
  const store = new Proxy(inner, { get: (t, k) => (k === "get" ? (...a) => { gets += 1; return t.get(...a); } : t[k]) });
  const app = createApp({ store });
  await Promise.all(Array.from({ length: 10 }, () => app.request(`/api/live?sid=${sid}&pid=${pid}`)));
  assert.equal(gets, 4);
  const r = await app.request("/api/vote", { method: "POST", headers: { "content-type": "application/json" }, body: "null" });
  assert.equal(r.status, 400);
});
