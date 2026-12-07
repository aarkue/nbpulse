"""nbpulse: the live session of a notebook course, with progress, exercise checks, polls and questions.

After each cell run, this module sends the position of the cell in the notebook, whether the
cell raised an error (only the type of the error, e.g., TypeError) and the time. It sends no
code and no output. The participant id is random and kept in ~/.nbpulse-id.
"""
import difflib
import json
import os
import threading
import urllib.request
import uuid

from IPython import get_ipython
from IPython.display import HTML, display

ADJECTIVES = ["Brisk", "Calm", "Clever", "Curious", "Eager", "Gentle", "Happy", "Keen", "Lucky", "Merry",
              "Nimble", "Patient", "Quiet", "Rapid", "Sunny", "Steady", "Swift", "Tidy", "Witty", "Bold"]
ANIMALS = ["Otter", "Fox", "Heron", "Lynx", "Badger", "Falcon", "Marten", "Beaver", "Owl", "Hare",
           "Ibex", "Wren", "Seal", "Crane", "Robin", "Gecko", "Panda", "Koala", "Puffin", "Bison"]


def nickname(pid):
    return f"{ADJECTIVES[int(pid[:4], 16) % len(ADJECTIVES)]} {ANIMALS[int(pid[4:8], 16) % len(ANIMALS)]}"


def _participant_id():
    path = os.path.join(os.path.expanduser("~"), ".nbpulse-id")
    try:
        with open(path) as f:
            pid = f.read().strip()
        if len(pid) == 16 and all(ch in "0123456789abcdef" for ch in pid):
            return pid
    except OSError:
        pass
    pid = uuid.uuid4().hex[:16]
    try:
        with open(path, "w") as f:
            f.write(pid)
    except OSError:
        pass
    return pid


class Live:
    def __init__(self, server, session, notebook, name="", source=""):
        """`source` is the URL of the notebook file, to find the position of each cell that runs."""
        self.server = server.rstrip("/")
        self.source = source
        self.session = session
        self.notebook = notebook
        self.name = (name or "").strip()
        self.pid = _participant_id()
        self.cells = self._load_cells()
        # The cells up to this one have run, as the live session needs the setup of the chapter.
        setup = next((i for i, cell in enumerate(self.cells) if cell["id"] == "live-setup"), -1)
        self.ran = set(range(setup + 1))
        self._register()
        self._send_progress(None, None)
        self._show("status")

    def exercise(self, number):
        """Shows the answer check of an exercise, with a button to tell the trainer you are stuck."""
        self._show("exercise", ex=number)

    def panel(self):
        """Shows the exercise time, the current poll and the questions of the session."""
        self._show("panel")

    def _load_cells(self):
        notebook = None
        # The open notebook file, as VS Code and Jupyter name it, or else the published notebook.
        shell = get_ipython()
        local = (shell.user_ns.get("__vsc_ipynb_file__") if shell else None) or os.environ.get("JPY_SESSION_NAME")
        try:
            if local and local.endswith(".ipynb") and os.path.exists(local):
                with open(local, encoding="utf-8") as f:
                    notebook = json.load(f)
        except Exception:
            notebook = None
        if notebook is None:
            try:
                with urllib.request.urlopen(self.source, timeout=5) as response:
                    notebook = json.load(response)
            except Exception:
                return []
        return [{"id": cell.get("id", ""), "source": "".join(cell["source"]).strip()}
                for cell in notebook["cells"] if cell["cell_type"] == "code"]

    def _exercises(self):
        return [{"n": int(cell["id"].rsplit("-", 1)[1]), "cell": index} for index, cell in enumerate(self.cells)
                if cell["id"].startswith("live-exercise-")]

    def _position(self, info):
        cell_id = getattr(info, "cell_id", None)
        if cell_id:
            for index, cell in enumerate(self.cells):
                if cell["id"] == cell_id:
                    return index
        # Colab does not pass cell ids, so the most similar cell of the notebook is used. Edited
        # exercise cells stay most similar to their original.
        source = (getattr(info, "raw_cell", "") or "").strip()
        if not source or not self.cells:
            return None
        best, best_ratio = None, 0.5
        for index, cell in enumerate(self.cells):
            matcher = difflib.SequenceMatcher(None, source, cell["source"], autojunk=False)
            if matcher.real_quick_ratio() > best_ratio and matcher.quick_ratio() > best_ratio:
                ratio = matcher.ratio()
                if ratio > best_ratio:
                    best, best_ratio = index, ratio
        return best

    def _register(self):
        shell = get_ipython()
        if shell is None:
            return
        for callback in list(shell.events.callbacks["post_run_cell"]):
            if getattr(callback, "nbpulse", False):
                shell.events.unregister("post_run_cell", callback)

        def on_run(result):
            position = self._position(result.info)
            error = result.error_in_exec or result.error_before_exec
            if position is not None and error is None:
                self.ran.add(position)
            self._send_progress(position, type(error).__name__ if error else None)

        setattr(on_run, "nbpulse", True)
        shell.events.register("post_run_cell", on_run)

    def _send_progress(self, position, error):
        self._post("/api/progress", {"nb": self.notebook, "name": self.name, "total": len(self.cells),
                                     "exercises": self._exercises(),
                                     "ran": sorted(self.ran), "cell": position, "error": error})

    def _post(self, path, data):
        payload = json.dumps({"sid": self.session, "pid": self.pid, **data}).encode()

        def send():
            try:
                request = urllib.request.Request(self.server + path, data=payload,
                                                 headers={"Content-Type": "application/json"})
                urllib.request.urlopen(request, timeout=3).close()
            except Exception:
                pass

        threading.Thread(target=send, daemon=True).start()

    def _show(self, kind, **extra):
        config = {"server": self.server, "sid": self.session, "pid": self.pid, "nb": self.notebook,
                  "name": self.name or nickname(self.pid), "named": bool(self.name), "kind": kind, **extra}
        element = "nbpulse-" + uuid.uuid4().hex[:8]
        script = (
            "(function(){var c=%s;var go=function(){window.NBPulse.mount(document.getElementById('%s'),c)};"
            "if(window.NBPulse){go()}else{var s=document.createElement('script');"
            "s.src=c.server+'/widget.js';s.onload=go;document.head.appendChild(s)}})();"
        ) % (json.dumps(config).replace("</", "<\\/"), element)
        display(HTML(f'<div id="{element}"></div><script>{script}</script>'))


class Off:
    """Stands in for the live session when it is switched off or not reachable."""

    def __getattr__(self, name):
        return lambda *args, **kwargs: None
