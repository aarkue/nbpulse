// Local development: the API with an in-memory store, plus the static pages.
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./src/app.js";

const port = Number(process.env.PORT || 8787);
const root = new Hono();
root.route("/", createApp());
root.get("/nbpulse.py", serveStatic({ path: "./public/nbpulse.py" }));
root.get("/s/:sid", serveStatic({ path: "./public/session.html" }));
root.get("/present/:sid", serveStatic({ path: "./public/present.html" }));
root.get("/o/:sid", serveStatic({ path: "./public/overlay.html" }));
root.use("/*", serveStatic({ root: "./public" }));
serve({ fetch: root.fetch, port }, () => console.log(`nbpulse on http://localhost:${port}/present/test?key=dev`));
