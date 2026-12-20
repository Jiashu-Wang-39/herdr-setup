#!/usr/bin/env python3
"""Claude Code hook: open a Herdr tab that follows each subagent live.

SubagentStart: opens a background tab (same space and folder as the parent
Claude) running viewer.py on the subagent's transcript.
SubagentStop: marks the subagent finished; the viewer then renames its tab
to "✓ ..." and keeps it open.

Does nothing when Claude isn't running inside Herdr.
"""
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "state")
HERDR = os.path.expanduser("~/.local/bin/herdr-app")
HC = os.path.expanduser("~/.local/bin/hc")


def herdr(*args):
    r = subprocess.run([HERDR, *args], capture_output=True, text=True, timeout=10)
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else None


def record(agent, **fields):
    """state/<agent>.sub: who started this subagent and whether it finished."""
    f = os.path.join(STATE, f"{agent}.sub")
    try:
        with open(f) as fh:
            data = json.load(fh)
    except Exception:
        data = {}
    data.update(fields)
    tmp = f + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(data, fh)
    os.replace(tmp, f)


def place_of(terminal):
    """The parent Claude's space, and where a new tab goes: after its tab and the
    subagent tabs already right under it (1-based, as tab.move counts)."""
    layout = herdr("ls") or {}
    for s in layout.get("spaces", []):
        tabs = s.get("tabs", [])
        for i, t in enumerate(tabs):
            if any(x.get("terminal") == terminal for x in t.get("terminals", [])):
                j = i + 1
                while j < len(tabs) and (tabs[j].get("name") or "")[:2] in ("↳ ", "✓ "):
                    j += 1
                return s["id"], j + 1
    return None, None


def main():
    data = json.load(sys.stdin)
    me = os.environ.get("HC_TERMINAL_ID")
    agent = data.get("agent_id")
    if not me or not agent or not os.path.exists(HERDR):
        return
    os.makedirs(STATE, exist_ok=True)
    event = data.get("hook_event_name")

    if event == "SubagentStop":
        open(os.path.join(STATE, f"{agent}.done"), "w").close()
        record(agent, finished=time.time())
        # Markers whose viewer already closed: drop them after a day.
        for name in os.listdir(STATE):
            f = os.path.join(STATE, name)
            if time.time() - os.path.getmtime(f) > 86400:
                os.remove(f)
        return

    if event != "SubagentStart":
        return
    transcript = data.get("transcript_path") or ""
    if not transcript.endswith(".jsonl"):
        return
    path = os.path.join(transcript[: -len(".jsonl")], "subagents", f"agent-{agent}.jsonl")
    kind = data.get("agent_type") or "subagent"
    # For the Agent Status panel: one box per subagent under the agent that started it.
    record(agent, parent=me, type=kind, path=path, started=time.time())
    req = {
        "name": f"↳ {kind}",
        "focus": False,
        "argv": ["python3", os.path.join(HERE, "claude-subagent"), path, agent, kind, data.get("cwd") or ""],
    }
    if data.get("cwd"):
        req["folder"] = data["cwd"]
    space, index = place_of(me)
    if space:
        req["space"] = space
    tab = herdr("do", "tab.new", json.dumps(req))
    if not tab or not tab.get("tab"):
        return
    with open(os.path.join(STATE, f"{agent}.tab"), "w") as f:
        f.write(tab["tab"])
    # The sidebar nests the tab under the Claude that started it.
    if tab.get("terminal"):
        subprocess.run([HC, "label", tab["terminal"], f"subagent.parent={me}"], capture_output=True, timeout=10)
    if index:
        herdr("do", "tab.move", json.dumps({"id": tab["tab"], "index": index}))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # never get in Claude's way
        print(f"herdr-subagent-tabs: {e}", file=sys.stderr)
    sys.exit(0)
