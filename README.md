<div align="center">
<img width="265" height="265" alt="nbpulse" src="https://github.com/user-attachments/assets/61085a6a-e8cb-4c18-9b31-63e7e083c753" />
</div>

# nbpulse

**A Pulse of Life for interactive Python (Jupyter) Notebook Sessions**


nbpulse is a small server for live notebook courses.
Participants work in their own Jupyter, VS Code, or Colab notebooks.
During the session, the trainer sees the progress of the group, and participants can check their answers, answer polls, and ask questions.

- **Presenter page** (`/present/<session>`): one row per participant, with one square per code cell of the notebook.
  Exercises are circles, which turn green when solved and amber when the participant asks for help.
  A red square marks a cell that failed when it last ran.
  The page also shows the current poll, the questions sorted by votes, and a timer for exercise blocks.
- **In the notebook**: a live cell after the setup connects the notebook to the session.
  `live.exercise(n)` shows the answer check of exercise `n`.
- **Session page** (`/s/<session>`): polls and questions in a browser tab, also without a notebook.
- **Widget** (`/widget.js`): the same panel, for embedding in another page.
- **Overlay** (`/o/<session>`): the timer and the current poll for an OBS Browser Source of 1920x1080, above the shared slides.
  The presenter page sets what it shows, e.g., the poll question or its results, as votes or as percent.

## What is sent

After each cell run, the notebook sends the position of the cell, the type of a raised error (e.g., `TypeError`), and the time.
It sends no code and no output.
Each participant gets a random id and a nickname, unless they set a name.
The server stores no IP addresses.
Vercel keeps request logs for a short time.

## The live cell

The live cell connects only while the session is active (`GET /api/active?sid=<session>`).
Outside a session, the same notebooks work without the server.
To find the position of each cell that runs, nbpulse reads the code cells of the open notebook file (in VS Code and Jupyter) or of `source`, the URL of the published notebook (e.g., in Colab).
Cells with the id `live-exercise-<n>` mark exercise `n`.

```python
try:
    import importlib, json, sys, tempfile, urllib.request
    URL, SESSION = "https://your-deployment.vercel.app", "course1"
    with urllib.request.urlopen(f"{URL}/api/active?sid={SESSION}", timeout=5) as r:
        assert json.load(r)["active"]
    with urllib.request.urlopen(f"{URL}/nbpulse.py", timeout=5) as r:
        open(f"{tempfile.gettempdir()}/nbpulse.py", "wb").write(r.read())
    sys.path.insert(0, tempfile.gettempdir())
    import nbpulse
    importlib.reload(nbpulse)
    live = nbpulse.Live(URL, SESSION, "chapter-1", source="https://.../chapter-1.ipynb")
except Exception:
    live = type("Off", (), {"__getattr__": lambda self, name: lambda *args, **kwargs: None})()
```

The exercises, their accepted answers, prepared polls, and the hint of the overlay are defined in `src/course.js`.

## Running locally

```sh
npm install
npm run dev
npm test
```

The presenter page is then at http://localhost:8787/present/test, with the key `dev`.
In the live cell, set `URL = "http://localhost:8787"`.
The local server keeps everything in memory, and a restart starts a new session.

## Deploying on Vercel

1. Run `vercel link`.
2. Add Upstash Redis from the Vercel Marketplace to the project.
   This sets `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`).
3. Set `PRESENTER_KEY` to a random secret of at least 16 characters (e.g., from `openssl rand -hex 16`).
   Without such a key, the presenter page stays off.
4. Set `SESSIONS` to the names of the active sessions (e.g., `course1,test`).
   With `SESSIONS` empty, no session is active.
5. Run `vercel deploy --prod`.

Each server instance caches the shared state for 1.5 s.
Thus, the number of Redis commands does not grow with the number of participants.

## During a session

The presenter key is stored only in the browser and sent as a header, never in a URL.
On the presenter page, the trainer can:

- open or close questions, or require approval before others see a question,
- pause polls, questions, and the timer in all notebooks (progress and answer checks keep working),
- hide a participant, together with their questions and votes, and show them again,
- reset the poll, the questions, the progress, or everything.

Participants are limited to a few requests per minute and action (e.g., 4 questions per minute).
If the server fails, the notebooks keep working, as all `live.*` calls then do nothing.
