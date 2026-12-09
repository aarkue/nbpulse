// Widgets of the live session, shared by the notebooks and the session page.
// NBPulse.mount(element, config) renders one widget; config.kind is status, exercise or panel.
(function () {
  if (window.NBPulse) return;

  const ADJECTIVES = ["Brisk", "Calm", "Clever", "Curious", "Eager", "Gentle", "Happy", "Keen", "Lucky", "Merry",
    "Nimble", "Patient", "Quiet", "Rapid", "Sunny", "Steady", "Swift", "Tidy", "Witty", "Bold"];
  const ANIMALS = ["Otter", "Fox", "Heron", "Lynx", "Badger", "Falcon", "Marten", "Beaver", "Owl", "Hare",
    "Ibex", "Wren", "Seal", "Crane", "Robin", "Gecko", "Panda", "Koala", "Puffin", "Bison"];
  const nickname = (pid) => `${ADJECTIVES[parseInt(pid.slice(0, 4), 16) % 20]} ${ANIMALS[parseInt(pid.slice(4, 8), 16) % 20]}`;

  const CSS = `
.nbp{--blue:#00549f;--blue-soft:#e3edf7;--ink:#1c2533;--muted:#5f6b7a;--line:#d9e0e8;--paper:#f6f8fa;
  --green:#3f8a1a;--green-soft:#e6f2de;--red:#b3061a;--red-soft:#f9e1e3;--amber:#9a6200;--amber-soft:#fdf0d5;
  font:14px/1.45 "Atkinson Hyperlegible Next","Atkinson Hyperlegible",system-ui,-apple-system,"Segoe UI",sans-serif;
  color:var(--ink);max-width:720px;margin:6px 0}
.nbp *{box-sizing:border-box}
.nbp button{font:inherit;cursor:pointer;border-radius:6px;border:1px solid var(--line);background:#fff;color:var(--ink);padding:5px 12px}
.nbp button:hover{border-color:var(--blue)}
.nbp button:focus-visible,.nbp input:focus-visible,.nbp textarea:focus-visible{outline:2px solid var(--blue);outline-offset:1px}
.nbp button.primary{background:var(--blue);border-color:var(--blue);color:#fff}
.nbp button.primary:hover{background:#00427d}
.nbp button:disabled{opacity:.55;cursor:default}
.nbp button.quiet{border-color:transparent;background:none;color:var(--muted);padding:5px 6px}
.nbp button.quiet:hover{color:var(--ink)}
.nbp input,.nbp textarea{font:inherit;color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:5px 9px;background:#fff}
.nbp textarea{width:100%;resize:vertical;min-height:2.6em}
.nbp .card{border:1px solid var(--line);border-radius:8px;background:#fff;padding:12px 14px}
.nbp .card.solved{border-color:#b9d9a6;background:var(--green-soft)}
.nbp .card.stuck{border-color:#e9c77d;background:var(--amber-soft)}
.nbp .title{font-weight:700;margin:0 0 2px}
.nbp .muted{color:var(--muted)}
.nbp .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.nbp .grow{flex:1}
.nbp .msg{margin-top:8px}
.nbp .msg.ok{color:var(--green)}
.nbp .msg.no{color:var(--red)}
.nbp .msg.wait{color:var(--amber)}
.nbp .status{display:flex;gap:10px;align-items:center;padding:8px 12px;background:var(--paper);border-radius:8px}
.nbp .dot{width:9px;height:9px;border-radius:50%;background:var(--green);flex:none}
.nbp .dot.off{background:var(--red)}
.nbp .section{margin-top:14px}
.nbp .section:first-child{margin-top:0}
.nbp .label{font-weight:700;margin-bottom:6px}
.nbp .block{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:10px 14px;border-radius:8px;background:var(--blue-soft)}
.nbp .block .time{font-weight:700;font-variant-numeric:tabular-nums;font-size:1.25em}
.nbp .block.over{background:var(--amber-soft)}
.nbp .options{display:grid;gap:6px}
.nbp .option{position:relative;text-align:left;padding:8px 12px;overflow:hidden}
.nbp .option .bar{position:absolute;inset:0 auto 0 0;background:var(--blue-soft);z-index:0;transition:width .4s}
.nbp .option span{position:relative;z-index:1}
.nbp .option .count{float:right;font-variant-numeric:tabular-nums;color:var(--muted)}
.nbp .option.mine{border-color:var(--blue);box-shadow:inset 0 0 0 1px var(--blue)}
.nbp .questions{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:6px}
.nbp .question{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:#fff}
.nbp .question.answered{opacity:.6}
.nbp .vote{display:flex;flex-direction:column;align-items:center;min-width:42px;padding:2px 6px;line-height:1.15}
.nbp .vote.on{border-color:var(--blue);color:var(--blue);background:var(--blue-soft)}
.nbp .vote b{font-variant-numeric:tabular-nums}
.nbp .empty{color:var(--muted);padding:6px 0}
.nbp .card-live:not(:empty){margin-top:12px;padding-top:12px;border-top:1px solid var(--line)}
.nbp .card-live .block{padding:6px 10px}
.nbp .card-live .block .time{font-size:1em}
.nbp .card-live .options{grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}
.nbp .card-live .label{display:none}
.nbp .status button.quiet{white-space:nowrap;margin-left:auto}
@media (prefers-reduced-motion:reduce){.nbp .option .bar{transition:none}}
`;

  function injectStyle() {
    if (document.getElementById("nbp-style")) return;
    const style = document.createElement("style");
    style.id = "nbp-style";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "style") el.style.cssText = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const child of children.flat(Infinity)) if (child != null && child !== false) el.append(child.nodeType ? child : String(child));
    return el;
  }

  // Like replaceChildren, but skips null and false and flattens arrays.
  function fill(el, ...children) {
    el.replaceChildren(...children.flat(Infinity).filter((c) => c != null && c !== false));
  }

  function api(cfg) {
    const base = cfg.server.replace(/\/$/, "") + "/api";
    const who = { sid: cfg.sid, pid: cfg.pid, name: cfg.named ? cfg.name : "" };
    return {
      async get(path) {
        const r = await fetch(`${base}${path}${path.includes("?") ? "&" : "?"}sid=${who.sid}&pid=${who.pid}`);
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
        return r.json();
      },
      async post(path, data) {
        const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...who, ...data }) });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json.error || r.statusText);
        return json;
      },
    };
  }

  const exerciseCache = {};
  function exercisesOf(cfg) {
    const key = cfg.server + cfg.nb;
    const load = () => fetch(`${cfg.server.replace(/\/$/, "")}/api/exercises/${cfg.nb}`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    // One retry. A failure is not cached: Running the cell again loads the exercises again.
    exerciseCache[key] ||= load()
      .catch(() => new Promise((resolve) => setTimeout(resolve, 1500)).then(load))
      .catch((e) => { delete exerciseCache[key]; throw e; });
    return exerciseCache[key];
  }

  const remember = (cfg, key, value) => {
    const k = `nbp:${cfg.sid}:${cfg.pid}:${key}`;
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem(k));
      localStorage.setItem(k, JSON.stringify(value));
    } catch { return null; }
  };

  // Polls only while the widget is on screen and the tab is visible.
  function whileVisible(el, intervalMs, tick) {
    let visible = true;
    let timer = null;
    const run = () => {
      clearTimeout(timer);
      if (!el.isConnected) return;
      if (visible && document.visibilityState === "visible") tick();
      timer = setTimeout(run, intervalMs);
    };
    if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { const was = visible; visible = e.isIntersecting; if (visible && !was) run(); }).observe(el);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") run(); });
    run();
    return () => run();
  }

  // One heartbeat per page while the tab is visible, so the trainer sees who still has the notebook open.
  const heartbeats = new Set();
  function presence(cfg) {
    if (heartbeats.has(cfg.pid)) return;
    heartbeats.add(cfg.pid);
    const client = api(cfg);
    const beat = () => { if (document.visibilityState === "visible") client.post("/presence", { nb: cfg.nb || "web" }).catch(() => {}); };
    beat();
    setInterval(beat, 45_000);
    document.addEventListener("visibilitychange", beat);
  }

  function status(el, cfg) {
    const dot = h("span", { class: "dot off" });
    const text = h("span", {}, "Connecting to the live session ...");
    el.append(h("div", { class: "status" }, dot, text));
    api(cfg).get("/live").then(() => {
      dot.className = "dot";
      const more = h("div", { class: "section" });
      const toggle = h("button", { class: "quiet", "aria-expanded": "false", onclick: () => {
        const open = toggle.getAttribute("aria-expanded") !== "true";
        toggle.setAttribute("aria-expanded", String(open));
        toggle.textContent = open ? "Hide polls and questions" : "Polls and questions";
        fill(more, );
        if (open) panel(more, cfg);
      } }, "Polls and questions");
      fill(text, 
        "Connected as ", h("b", {}, cfg.name), ". ",
        cfg.named ? "" : "Set NAME above if the trainer should see your name.");
      text.parentNode.append(toggle);
      el.append(more);
    }).catch(() => {
      text.textContent = "The live session is not reachable. The notebook works as usual.";
    });
  }

  async function exercise(el, cfg) {
    const client = api(cfg);
    const key = `ex:${cfg.nb}:${cfg.ex}`;
    let state = remember(cfg, key) || { solved: false, stuck: false };
    let list;
    try { list = await exercisesOf(cfg); } catch { list = {}; }
    const ex = list[cfg.ex] || { title: "", prompt: "", check: false };

    const card = h("div", { class: "card" });
    el.append(card);
    let live = null;
    let message = null;

    const save = () => remember(cfg, key, state);
    const setStuck = async (stuck) => {
      try {
        await client.post("/stuck", { nb: cfg.nb, ex: cfg.ex, stuck });
        state.stuck = stuck;
        message = stuck ? { kind: "wait", text: "The trainer sees that you are stuck at this exercise." } : null;
      } catch { message = { kind: "no", text: "The live session is not reachable." }; }
      save(); render();
    };
    const submit = async (value) => {
      try {
        const result = await client.post("/answer", { nb: cfg.nb, ex: cfg.ex, value });
        if (result.ok) { state.solved = true; state.stuck = false; state.answer = value; }
        const others = result.ok && result.solvedBy ? ` ${result.solvedBy} ${result.solvedBy === 1 ? "other has" : "others have"} solved it as well.` : "";
        message = { kind: result.ok ? "ok" : "no", text: result.message + others };
      } catch (e) { message = { kind: "no", text: e.message || "The live session is not reachable." }; }
      save(); render();
    };

    function render() {
      card.className = "card" + (state.solved ? " solved" : state.stuck ? " stuck" : "");
      const input = h("input", { type: "text", inputmode: "decimal", size: 10, "aria-label": "Your answer", value: state.answer || "",
        disabled: state.solved, onkeydown: (e) => { if (e.key === "Enter") submit(input.value); } });
      const action = ex.check
        ? h("div", { class: "row" }, input, ex.unit ? h("span", { class: "muted" }, ex.unit) : null,
            h("button", { class: "primary", disabled: state.solved, onclick: () => submit(input.value) }, state.solved ? "Solved" : "Check answer"))
        : h("button", { class: "primary", disabled: state.solved, onclick: () => submit("") }, state.solved ? "Done" : "Mark as done");
      fill(card, 
        h("div", { class: "row" },
          h("div", { class: "grow" },
            h("p", { class: "title" }, `${ex.bonus ? "Bonus exercise" : "Exercise"} ${cfg.ex}${ex.title ? `: ${ex.title}` : ""}`),
            ex.prompt ? h("div", { class: "muted" }, ex.prompt) : null),
          state.solved ? null : h("button", { class: "quiet", onclick: () => setStuck(!state.stuck) }, state.stuck ? "I'm not stuck anymore" : "I'm stuck")),
        h("div", { class: "section" }, action),
        message ? h("div", { class: `msg ${message.kind}`, role: "status" }, message.text) : null,
        live);
    }
    live = h("div", { class: "card-live" });
    render();
    panel(live, cfg, { questions: false });
  }

  function panel(el, cfg, { questions: withQuestions = true } = {}) {
    const client = api(cfg);
    let data = null;
    let serverOffset = 0;
    let error = null;
    let draft = "";
    let notice = null;
    const root = withQuestions ? h("div", {}) : el;
    if (withQuestions) el.append(root);

    const refresh = async () => {
      try { data = await client.get("/live"); serverOffset = data.serverTime - Date.now(); error = null; }
      catch { error = "The live session is not reachable."; }
      render();
    };
    whileVisible(el, 4000, refresh);
    const clock = setInterval(() => { if (!el.isConnected) clearInterval(clock); else if (data?.block) renderBlock(); }, 1000);

    const blockSlot = h("div", {});
    function renderBlock() {
      const block = data?.block;
      if (!block) return fill(blockSlot, );
      const left = block.until - (Date.now() + serverOffset);
      const until = new Date(block.until - serverOffset).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const minutes = Math.ceil(left / 60000);
      fill(blockSlot, h("div", { class: "section" }, h("div", { class: "block" + (left <= 0 ? " over" : "") },
        h("span", {}, block.label, h("span", { class: "muted" }, ` until ${until}`)),
        h("span", { class: "time" }, left <= 0 ? "Time is up" : minutes <= 1 ? "1 min left" : `${minutes} min left`))));
    }

    async function vote(poll, option) {
      try { await client.post("/vote", { poll: poll.id, option }); await refresh(); }
      catch (e) { error = e.message; render(); }
    }
    async function ask(textarea) {
      const text = textarea.value.trim();
      if (!text) return textarea.focus();
      try {
        const r = await client.post("/ask", { text });
        draft = "";
        notice = r.pending ? "Thanks. Your question appears for everyone once the trainer approves it." : null;
        await refresh();
      }
      catch (e) { error = e.message; render(); }
    }
    async function upvote(q) {
      try { await client.post("/upvote", { qid: q.id, up: !q.voted }); await refresh(); }
      catch (e) { error = e.message; render(); }
    }

    function render() {
      if (data?.paused) {
        if (!withQuestions) return fill(root);
        return fill(root, h("div", { class: "empty" }, "Polls and questions are paused right now. Your progress still counts."));
      }
      renderBlock();
      const poll = data?.poll;
      const max = poll?.counts ? Math.max(1, ...poll.counts) : 1;
      const pollSection = h("div", { class: "section" },
        h("div", { class: "label" }, "Poll"),
        poll
          ? h("div", {},
              h("div", { style: "margin-bottom:8px" }, poll.text, poll.open ? null : h("span", { class: "muted" }, " (closed)")),
              h("div", { class: "options" }, poll.options.map((option, i) =>
                h("button", { class: "option" + (poll.mine === i ? " mine" : ""), disabled: !poll.open, "aria-pressed": poll.mine === i ? "true" : "false", onclick: () => vote(poll, i) },
                  poll.counts ? h("div", { class: "bar", style: `width:${(100 * poll.counts[i]) / max}%` }) : null,
                  h("span", {}, option), poll.counts ? h("span", { class: "count" }, poll.counts[i]) : null))),
              h("div", { class: "muted", style: "margin-top:6px" },
                poll.mine == null ? (poll.open ? "Pick one answer. You can change it while the poll is open." : "") : "Your answer is saved."))
          : h("div", { class: "empty" }, "No poll right now."));

      const textarea = h("textarea", { rows: 2, placeholder: "Your question, anonymous unless you set a name", "aria-label": "Your question",
        oninput: (e) => { draft = e.target.value; },
        onkeydown: (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask(e.target); } });
      textarea.value = draft;
      const questions = data?.questions || [];
      const closed = data?.questionMode === "closed";
      const questionSection = h("div", { class: "section" },
        h("div", { class: "label" }, "Questions"),
        closed
          ? h("div", { class: "empty" }, "Questions are closed right now. Ask in the chat of the call.")
          : h("div", { class: "row" }, h("div", { class: "grow" }, textarea), h("button", { class: "primary", onclick: () => ask(textarea) }, "Ask")),
        notice && !closed ? h("div", { class: "muted", style: "margin-top:6px" }, notice) : null,
        questions.length
          ? h("ul", { class: "questions" }, questions.map((q) => h("li", { class: "question" + (q.answered ? " answered" : "") },
              h("button", { class: "vote" + (q.voted ? " on" : ""), disabled: q.own, "aria-label": q.voted ? "Remove your vote" : "Vote for this question", onclick: () => upvote(q) },
                h("span", { "aria-hidden": "true" }, "▲"), h("b", {}, q.votes)),
              h("div", { class: "grow" }, q.text, h("div", { class: "muted" }, [q.name, q.own ? "your question" : null, q.pending ? "waits for approval" : null, q.answered ? "answered" : null].filter(Boolean).join(", "))))))
          : closed ? null : h("div", { class: "empty" }, "No questions yet. Vote for questions you want answered too."));

      const focused = document.activeElement === root.querySelector("textarea");
      if (!withQuestions) {
        // Inside an exercise card: only the exercise time and an open poll, nothing when both are absent.
        fill(root, data?.block ? blockSlot : null, poll && poll.open ? pollSection : null);
        return;
      }
      fill(root, blockSlot, pollSection, questionSection, error ? h("div", { class: "msg no" }, error) : null);
      if (focused) { textarea.focus(); textarea.setSelectionRange(draft.length, draft.length); }
    }
    render();
  }

  window.NBPulse = {
    nickname,
    mount(el, cfg) {
      injectStyle();
      el.classList.add("nbp");
      if (cfg.kind === "status" || (cfg.kind === "panel" && !cfg.nb)) presence(cfg);
      ({ status, exercise, panel })[cfg.kind]?.(el, cfg);
    },
  };
})();
