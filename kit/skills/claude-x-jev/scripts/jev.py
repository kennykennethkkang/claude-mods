#!/usr/bin/env python3
"""
claude-x-jev  ·  scripts/jev.py

The one place this skill talks to Jev. Zero dependencies (Python 3.8+, stdlib only).

Jev is a decision model from TypeSafe, served through the OpenRouter Decisions API:
    POST https://openrouter.ai/api/alpha/decisions
It is NOT a chat model. Sending it to /chat/completions returns HTTP 400.

Local only (Switchboard Lab switch, on unless ~/.claude/switchboard/testing/profiles.json has "localOnly": false):
every question goes to a local Ollama model instead (JEV_LOCAL_MODEL, default qwen3 4b) and no call reaches
OpenRouter. Answers keep Jev's shape: the probabilities come from the model's token logprobs, cost is 0,
and gate leaves the normal permission prompt in place.

Subcommands
    status                    key present, credits, model uptime
    presets                   list presets found on this machine
    lint     --preset X       static checks on a preset's questions and criteria
    ask      --preset X --input items.json     run every question over every item
    route    --preset X --input items.json     ask, then split into sure / unsure files
    gate     --preset tool-gate --state '{...}'  approve / block / review one action
    match    --preset match-entity --input pairs.json   pairwise "same thing?" checks
    tune     --results run.jsonl --truth truth.jsonl --question Q   pick a threshold
    bench    --a run_a.jsonl --b run_b.jsonl --questions Q1,Q2      agreement table

Every run prints a one-line summary to stderr: items, wall time, mean latency, cost.
"""
import argparse
import atexit
import csv
import io
import json
import math
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None

# IPv4 first: where IPv6 resolves but does not route (phone hotspot, 2026-12-07), urllib waited the
# full timeout on each IPv6 address, so every Decisions call took 120 s instead of 0.3 s
_gai = socket.getaddrinfo
socket.getaddrinfo = lambda *a, **k: sorted(_gai(*a, **k), key=lambda i: i[0] != socket.AF_INET)

API_URL = "https://openrouter.ai/api/alpha/decisions"
CREDITS_URL = "https://openrouter.ai/api/v1/credits"
ENDPOINTS_URL = "https://openrouter.ai/api/v1/models/typesafe/jev-1.13/endpoints"
DEFAULT_MODEL = "typesafe/jev-1.13"
HERE = os.path.dirname(os.path.abspath(__file__))
SKILL_ROOT = os.path.dirname(HERE)
def _real_home():
    try:
        import pwd
        return pwd.getpwuid(os.getuid()).pw_dir
    except (ImportError, KeyError):  # Windows has no pwd
        return os.path.expanduser("~")


# the user record, not HOME or another env var: paid-guard lets jev.py runs through on this file's word,
# so a command must not point it at a file of its own
TESTING = os.path.join(_real_home(), ".claude", "switchboard", "testing")
MEMORY = os.path.join(_real_home(), ".claude", "switchboard", "memory.json")
LOCAL_URL = os.environ.get("JEV_LOCAL_URL", "http://127.0.0.1:11434")
LOCAL_MODEL = os.environ.get("JEV_LOCAL_MODEL", "qwen3:4b-instruct-2507-q4_K_M")
LOCAL_CTX = 8192  # 16 GB Mac: half the KV cache of 16k, and a crowd-ab item is about 1.5k tokens
LETTERS = "abcdefghijklmnopqrstuvwxyz"


def local_only(testing=TESTING):
    """Switchboard Lab's "local models only" switch; on unless the Lab saved it off."""
    try:
        with open(os.path.join(testing, "profiles.json"), encoding="utf-8") as fh:
            return json.load(fh).get("localOnly") is not False
    except (OSError, ValueError, AttributeError):
        return True


LOCAL = local_only()


# ----------------------------------------------------------------------------
# Small helpers
# ----------------------------------------------------------------------------
def die(msg, code=1):
    sys.stderr.write("[jev] " + msg + "\n")
    sys.exit(code)


# Switchboard draws runs live from one JSON line per decision, never the item's text.
LIVE_DIR = os.path.join(os.path.expanduser("~"), ".claude", "switchboard", "jev")
LIVE_KEEP = 50
LEDGER_MAX = 4 << 20
_live_lock = threading.Lock()


def live_write(path, obj):
    if not path:
        return
    try:
        with _live_lock:
            # the gate ledger rolls to .1 past 4 MB, like jev-project.mjs appendCapped
            if os.path.basename(path) == "gate.jsonl" and os.path.exists(path) and os.path.getsize(path) >= LEDGER_MAX:
                os.replace(path, path + ".1")
            with open(path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(obj, ensure_ascii=False) + "\n")
    except OSError:
        pass


def live_start(cmd, preset, n, model):
    """Opens a run file when Switchboard is installed; returns its path or None."""
    if not os.path.isdir(os.path.dirname(LIVE_DIR)):
        return None
    try:
        os.makedirs(LIVE_DIR, exist_ok=True)
        keep = {"gate.jsonl", "corrections.jsonl"}
        runs = sorted((f for f in os.listdir(LIVE_DIR) if f.endswith(".jsonl") and f not in keep),
                      key=lambda f: os.path.getmtime(os.path.join(LIVE_DIR, f)))
        for f in runs[: max(0, len(runs) - LIVE_KEEP + 1)]:
            os.remove(os.path.join(LIVE_DIR, f))
    except OSError:
        return None
    run = "%d-%d" % (int(time.time() * 1000), os.getpid())
    path = os.path.join(LIVE_DIR, run + ".jsonl")
    name = os.path.basename(preset.get("_path", "")).rsplit(".", 1)[0]
    qs = {q: {"type": s.get("type"), "labels": list(s.get("criteria", {})) if s.get("type") == "choice" else []} for q, s in preset["questions"].items()}
    live_write(path, {"t": "start", "run": run, "cmd": cmd, "preset": name, "items": n, "model": model,
                      "questions": qs, "display": preset.get("display_fields") or [], "at": int(time.time() * 1000)})
    return path


def live_row(row, display):
    """A result row for the live file: answers kept, display fields cut to a glance, no state."""
    out = {k: v for k, v in row.items() if k not in display and k != "_state" and not k.endswith("_probs") and not k.endswith("_legend")}
    out["show"] = {f: str(row[f])[:120] for f in display if f in row}
    return out


def saved_key(name):
    """The key Switchboard's Sign-ins saved: the macOS Keychain, else ~/.claude/switchboard/keys/NAME."""
    try:
        r = subprocess.run(["security", "find-generic-password", "-s", "switchboard", "-a", name, "-w"], capture_output=True, text=True, timeout=10)
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        with open(os.path.join(os.path.expanduser("~"), ".claude", "switchboard", "keys", name)) as f:
            return f.read().strip()
    except OSError:
        return ""


def env_key():
    """OPENROUTER_API_KEY from the env first, else the saved one."""
    return os.environ.get("OPENROUTER_API_KEY", "").strip() or saved_key("OPENROUTER_API_KEY")


def api_key():
    key = env_key()
    if not key:
        die(
            "OPENROUTER_API_KEY is not set. Paste it in Switchboard (Settings, Accounts, API keys), run /claude-x-jev setup, or:\n"
            "       export OPENROUTER_API_KEY=sk-or-...   (key from https://openrouter.ai/settings/keys)"
        )
    return key


def preset_dirs():
    dirs = []
    env = os.environ.get("JEV_PRESET_DIR")
    if env:
        dirs.append(env)
    dirs.append(os.path.join(os.getcwd(), ".claude", "jev-presets"))
    dirs.append(os.path.join(os.path.expanduser("~"), ".claude", "jev-presets"))
    dirs.append(os.path.join(SKILL_ROOT, "presets", "user"))
    dirs.append(os.path.join(SKILL_ROOT, "presets"))
    return [d for d in dirs if os.path.isdir(d)]


def load_preset(name_or_path):
    if os.path.isfile(name_or_path):
        path = name_or_path
    else:
        path = None
        for d in preset_dirs():
            cand = os.path.join(d, name_or_path + ".json")
            if os.path.isfile(cand):
                path = cand
                break
        if not path:
            die("preset '%s' not found. Searched: %s" % (name_or_path, ", ".join(preset_dirs())))
    with open(path, "r", encoding="utf-8") as fh:
        preset = json.load(fh)
    preset["_path"] = path
    preset.setdefault("model", DEFAULT_MODEL)
    preset.setdefault("thresholds", {})
    preset.setdefault("rules", [])
    if "questions" not in preset or not isinstance(preset["questions"], dict):
        die("preset %s has no 'questions' object" % path)
    return preset


def load_items(path):
    """JSON array, JSONL, or CSV. '-' reads stdin. Every item becomes a dict with an _id."""
    if path == "-":
        raw = sys.stdin.read()
        ext = ".json"
    else:
        with open(path, "r", encoding="utf-8") as fh:
            raw = fh.read()
        ext = os.path.splitext(path)[1].lower()
    raw = raw.strip()
    items = []
    if ext == ".csv":
        for row in csv.DictReader(io.StringIO(raw)):
            items.append(dict(row))
    elif ext == ".jsonl" or (ext != ".json" and "\n" in raw and raw[0] == "{"):
        for line in raw.splitlines():
            line = line.strip()
            if line:
                items.append(json.loads(line))
    else:
        data = json.loads(raw)
        if isinstance(data, dict):
            data = [data]
        items = list(data)
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            die("item %d is not an object" % i)
        it.setdefault("_id", str(i))
    return items


def build_state(item, preset, max_chars):
    fields = preset.get("state_fields")
    state = {}
    for k, v in item.items():
        if k.startswith("_"):
            continue
        if fields and k not in fields:
            continue
        if isinstance(v, str) and max_chars and len(v) > max_chars:
            v = v[:max_chars]
        state[k] = v
    return state


def post_json(url, body, key, timeout):
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_json(url, key, timeout=20):
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + key})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def local_options(spec):
    if spec.get("type") == "score":
        return [str(c) for c in spec["criteria"]]
    if spec.get("type") == "choice":
        return [str(c) for c in spec["criteria"].values()]
    return ["Yes.", "No."]


def local_prompt(questions):
    """Every question with lettered answers; the same for every item, so Ollama keeps it cached."""
    lines = ["You judge the item the user sends. A name in backticks is one of its fields.",
             "Reply with one letter per question, in order, separated by spaces, and nothing else.", ""]
    for i, spec in enumerate(questions.values(), 1):
        lines.append("%d. %s" % (i, spec.get("instructions", "")))
        lines += ["   %s) %s" % (l, o) for l, o in zip(LETTERS, local_options(spec))]
    return "\n".join(lines)


def local_state(state):
    # longest field first: an option text shared by many items stays in Ollama's prefix cache
    keys = sorted(state, key=lambda k: -len(str(state[k])))
    return "\n\n".join("`%s`:\n%s" % (k, state[k] if isinstance(state[k], str) else json.dumps(state[k])) for k in keys)


def local_answers(logprobs, questions):
    """Jev-shaped answers from the letter tokens: each answer's probabilities are its top logprobs over the valid letters."""
    answers, toks = {}, iter(logprobs)
    clean = lambda t: t.strip(" \t\n.,:;()\"'").lower()
    for q, spec in questions.items():
        valid = LETTERS[:len(local_options(spec))]
        tok = next((t for t in toks if len(clean(t.get("token", ""))) == 1 and clean(t["token"]) in valid), None)
        if tok is None:
            raise RuntimeError("local model gave no answer for %s" % q)
        p = dict.fromkeys(valid, 0.0)
        for alt in tok.get("top_logprobs") or [tok]:
            if clean(alt.get("token", "")) in p and len(clean(alt["token"])) == 1:
                p[clean(alt["token"])] += math.exp(alt["logprob"])
        total = sum(p.values()) or 1.0
        p = [p[l] / total for l in valid]
        best = max(range(len(p)), key=p.__getitem__)
        if spec.get("type") == "score":
            answers[q] = {"type": "score", "score": round(sum(i * x for i, x in enumerate(p)), 4), "confidence": round(p[best], 4),
                          "probabilities": {str(i): round(x, 4) for i, x in enumerate(p)},
                          "legend": {str(i): c for i, c in enumerate(spec["criteria"])}}
        elif spec.get("type") == "choice":
            keys = list(spec["criteria"])
            answers[q] = {"type": "choice", "choice": keys[best], "confidence": round(p[best], 4),
                          "probabilities": {k: round(x, 4) for k, x in zip(keys, p)}}
        else:
            answers[q] = {"type": "noul", "noul": round(p[0], 4)}
    return answers


def keep_alive(now=None, file=MEMORY):
    """How long Ollama keeps the 3 GB model after a call: its usual 5 min, 20 s while Switchboard says this computer is nearly out of memory."""
    try:
        with open(file, encoding="utf-8") as fh:
            m = json.load(fh)
        low = m.get("low") is True and (now or time.time()) - m["at"] / 1000 < 300
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        low = False
    return "20s" if low else "5m"


def local_decide(state, questions, timeout):
    body = {"model": LOCAL_MODEL, "stream": False, "keep_alive": keep_alive(), "logprobs": True, "top_logprobs": 20,
            "options": {"temperature": 0, "num_predict": 3 * len(questions) + 8, "num_ctx": LOCAL_CTX},
            "messages": [{"role": "system", "content": local_prompt(questions)}, {"role": "user", "content": local_state(state)}]}
    out = post_json(LOCAL_URL + "/api/chat", body, "", timeout)
    return {"answers": local_answers(out.get("logprobs") or [], questions), "usage": {"cost": 0}}


# Ollama keeps one model loaded here (MAX_LOADED_MODELS=1), so a job on another model swaps it on every call.
# Each job holds <pid>.json (model, job) in this folder; MiroFish's sb-pilot.py uses the same functions.
QUEUE = os.path.join(_real_home(), ".claude", "switchboard", "ollama-queue")


def pid_alive(pid):
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def queue_holders(folder):
    """Live holders other than this process; drops files whose pid is gone."""
    live = []
    for name in os.listdir(folder):
        if not name.endswith(".json") or name == "%d.json" % os.getpid():
            continue
        path = os.path.join(folder, name)
        try:
            with open(path, encoding="utf-8") as fh:
                h = json.load(fh)
            alive = pid_alive(int(h["pid"]))
        except (OSError, ValueError, KeyError, TypeError, OverflowError):
            alive = False
        if alive:
            live.append(h)
        else:
            release_slot(path)
    return live


def release_slot(path):
    try:
        if path:
            os.remove(path)
    except OSError:
        pass


def ollama_slot(model, job, folder=QUEUE, pause=5, say=None, sleep=time.sleep):
    """Waits while a live job holds Ollama with another model, then holds it for this one until release or exit."""
    if fcntl is None:  # shortcut: no queue on Windows (os.kill(pid, 0) ends the process there), add one if Ollama jobs run there
        return None
    say = say or (lambda m: sys.stderr.write("[jev] " + m + "\n"))
    os.makedirs(folder, exist_ok=True)
    mine = os.path.join(folder, "%d.json" % os.getpid())
    told = 0
    while True:
        with open(os.path.join(folder, "queue.lock"), "a") as guard:
            fcntl.flock(guard, fcntl.LOCK_EX)
            busy = [h for h in queue_holders(folder) if h.get("model") != model]
            if not busy:
                with open(mine, "w", encoding="utf-8") as fh:
                    json.dump({"pid": os.getpid(), "model": model, "job": job, "at": int(time.time())}, fh)
                atexit.register(release_slot, mine)
                return mine
        if time.time() - told >= 60:
            say("waiting for Ollama: %s (pid %s) is running %s; %s starts when it ends" % (busy[0].get("job"), busy[0]["pid"], busy[0].get("model"), job))
            told = time.time()
        sleep(pause)


def local_ready():
    """Dies unless Ollama answers and has the local model, then waits its turn in the Ollama queue."""
    try:
        names = [m.get("name") for m in get_json(LOCAL_URL + "/api/tags", "", timeout=10).get("models", [])]
    except Exception as e:
        die("Local only is on (Switchboard Lab), but Ollama does not answer at %s (%s). Start it (brew services start ollama) or turn Local only off in Lab." % (LOCAL_URL, e))
    if LOCAL_MODEL not in names and LOCAL_MODEL + ":latest" not in names:
        die("Local only is on (Switchboard Lab), but Ollama has no %s. Run: ollama pull %s" % (LOCAL_MODEL, LOCAL_MODEL))
    ollama_slot(LOCAL_MODEL, "Jev " + (sys.argv[1] if len(sys.argv) > 1 else ""))


def decide(state, questions, model, key, timeout=60, retries=4):
    """One Decisions request, or one local model call when Local only is on. Retries on 429 / 5xx / network. Raises on 4xx."""
    body = {"model": model, "state": state, "questions": questions}
    delay = 1.0
    last = None
    for attempt in range(retries + 1):
        try:
            t0 = time.time()
            out = local_decide(state, questions, timeout) if LOCAL else post_json(API_URL, body, key, timeout)
            out["_latency_s"] = round(time.time() - t0, 3)
            return out
        except urllib.error.HTTPError as e:
            text = e.read().decode("utf-8", "ignore")
            if e.code in (429, 500, 502, 503, 504) and attempt < retries:
                last = "HTTP %d" % e.code
                time.sleep(delay)
                delay *= 2
                continue
            raise RuntimeError("HTTP %d: %s" % (e.code, text[:400]))
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            if attempt < retries:
                last = str(e)
                time.sleep(delay)
                delay *= 2
                continue
            raise RuntimeError("network: %s" % e)
    raise RuntimeError("gave up: %s" % last)


def flatten_answers(answers):
    """Turn the API's per-question objects into flat, predictable fields."""
    flat = {}
    for q, a in answers.items():
        t = a.get("type")
        if t == "choice":
            flat[q] = a.get("choice")
            flat[q + "_conf"] = a.get("confidence")
            flat[q + "_probs"] = a.get("probabilities", {})
        elif t == "noul":
            flat[q] = a.get("noul")
        elif t == "score":
            flat[q] = a.get("score")
            flat[q + "_conf"] = a.get("confidence")
            flat[q + "_probs"] = a.get("probabilities", {})
            flat[q + "_legend"] = a.get("legend", {})
        else:
            flat[q] = a
    return flat


def apply_rules(flat, rules):
    """Reconcile answers. Jev answers questions independently; rules connect them.

    rule = {"when": {"q": "value"} | {"q": {"gte": 0.8}} | {"q": {"lte": 0.1}}, "set": {"q2": "value"}}
    All conditions in 'when' must hold. Rules run in order. Returns names of rules that fired.
    """
    fired = []
    for i, rule in enumerate(rules):
        ok = True
        for q, cond in rule.get("when", {}).items():
            v = flat.get(q)
            if isinstance(cond, dict):
                if "gte" in cond and not (isinstance(v, (int, float)) and v >= cond["gte"]):
                    ok = False
                if "lte" in cond and not (isinstance(v, (int, float)) and v <= cond["lte"]):
                    ok = False
                if "equals" in cond and v != cond["equals"]:
                    ok = False
            else:
                if v != cond:
                    ok = False
            if not ok:
                break
        if ok and rule.get("when"):
            for q, val in rule.get("set", {}).items():
                flat[q] = val
                flat[q + "_by_rule"] = True
            fired.append(rule.get("name", "rule_%d" % i))
    return fired


def is_sure(flat, questions, thresholds, default_threshold):
    """True when every thresholded question clears its bar.

    choice / score: confidence >= threshold
    noul:           probability outside the [low, high] band  (default band: 0.2 .. 0.8)
    """
    for q, spec in questions.items():
        t = thresholds.get(q, default_threshold)
        if flat.get(q + "_by_rule"):
            continue
        if spec.get("type") in ("choice", "score"):
            conf = flat.get(q + "_conf")
            if conf is None or conf < float(t):
                return False
        elif spec.get("type") == "noul":
            p = flat.get(q)
            if isinstance(t, dict):
                low, high = float(t.get("low", 0.2)), float(t.get("high", 0.8))
            else:
                low, high = 0.2, 0.8
            if p is None or (low < p < high):
                return False
    return True


# ----------------------------------------------------------------------------
# Subcommands
# ----------------------------------------------------------------------------
def cmd_status(args):
    if LOCAL:
        print("mode:       local only (Switchboard Lab), no OpenRouter calls")
        local_ready()
        t0 = time.time()
        try:
            r = decide({"text": "ping"}, {"ok": {"type": "noul", "instructions": "Is `text` the word ping?"}}, LOCAL_MODEL, "")
            print("live call:  ok  (%.0f ms, %s at %s, answer %.2f)" % ((time.time() - t0) * 1000, LOCAL_MODEL, LOCAL_URL, r["answers"]["ok"]["noul"]))
        except Exception as e:
            die("local call failed: %s" % e)
        return
    key = api_key()
    print("key:        present (OPENROUTER_API_KEY)")
    try:
        c = get_json(CREDITS_URL, key)["data"]
        left = float(c.get("total_credits", 0)) - float(c.get("total_usage", 0))
        print("credits:    $%.2f left  (bought $%.2f, used $%.2f)" % (left, c["total_credits"], c["total_usage"]))
    except Exception as e:
        print("credits:    could not read (%s)" % e)
    try:
        ep = get_json(ENDPOINTS_URL, key)["data"]["endpoints"][0]
        lat = ep.get("latency_last_30m", {})
        print("model:      %s via %s" % (ep.get("model_id"), ep.get("provider_name")))
        print("uptime 24h: %s%%   p50 latency: %s ms   price: %s prompt, %s completion"
              % (ep.get("uptime_last_1d"), lat.get("p50"), ep["pricing"]["prompt"], ep["pricing"]["completion"]))
    except Exception as e:
        print("model:      could not read endpoint (%s)" % e)
    t0 = time.time()
    try:
        r = decide({"text": "ping"}, {"ok": {"type": "noul", "instructions": "Is `text` the word ping?"}}, DEFAULT_MODEL, key)
        print("live call:  ok  (%.0f ms, cost $%.6f, answer %.2f)" % ((time.time() - t0) * 1000, r["usage"]["cost"], r["answers"]["ok"]["noul"]))
    except Exception as e:
        die("live call failed: %s" % e)


def cmd_presets(args):
    seen = set()
    for d in preset_dirs():
        for f in sorted(os.listdir(d)):
            if f.endswith(".json") and f[:-5] not in seen:
                seen.add(f[:-5])
                try:
                    with open(os.path.join(d, f)) as fh:
                        p = json.load(fh)
                    print("%-18s %-60s %s" % (f[:-5], (p.get("description") or "")[:60], d))
                except Exception:
                    print("%-18s (unreadable) %s" % (f[:-5], d))


LINT_TELLS = ("etc", "and so on", "maybe", "might", "something like", "various", "general")


def lint_preset(preset):
    """Returns (errors, warnings). Errors block a run. Warnings are advice."""
    errors, warns = [], []
    qs = preset["questions"]
    if not qs:
        errors.append("no questions")
    for q, spec in qs.items():
        t = spec.get("type")
        ins = (spec.get("instructions") or "").strip()
        if t not in ("choice", "noul", "score"):
            errors.append("%s: type must be choice | noul | score" % q)
            continue
        if not ins:
            errors.append("%s: missing instructions" % q)
        elif len(ins) < 15:
            warns.append("%s: instructions are very short (%d chars). Say what to judge and on what field." % (q, len(ins)))
        if t == "choice":
            crit = spec.get("criteria")
            if not isinstance(crit, dict) or len(crit) < 2:
                errors.append("%s: choice needs 'criteria' as an object with 2+ labels" % q)
            else:
                for label, desc in crit.items():
                    if not desc or len(desc.strip()) < 12:
                        warns.append("%s.%s: criterion is too thin to separate it from its neighbours" % (q, label))
                    if any(w in desc.lower() for w in LINT_TELLS):
                        warns.append("%s.%s: vague words (%s). Replace with an observable cue." % (q, label, ", ".join(w for w in LINT_TELLS if w in desc.lower())))
                catch_all = ("other", "none", "not_applicable", "unclear", "unspecified", "unknown", "non_pitch", "noise", "irrelevant", "neither")
                if not spec.get("exhaustive") and not any(k in catch_all for k in crit):
                    warns.append("%s: no catch-all label (other / not_applicable). Items that fit nothing get forced into a wrong bucket. Add one, or set \"exhaustive\": true if the labels truly cover every case." % q)
        elif t == "score":
            crit = spec.get("criteria")
            if not isinstance(crit, list) or len(crit) < 2:
                errors.append("%s: score needs 'criteria' as an ORDERED list of level descriptions (index 0 = lowest)" % q)
        elif t == "noul":
            if "criteria" in spec:
                warns.append("%s: noul takes only instructions; 'criteria' is ignored" % q)
            if not any(ch in ins for ch in "?`"):
                warns.append("%s: noul instructions should read as a yes/no statement or question that names the field it judges" % q)
    for q, t in preset.get("thresholds", {}).items():
        if q not in qs:
            errors.append("thresholds.%s: no such question" % q)
    for i, rule in enumerate(preset.get("rules", [])):
        for q in list(rule.get("when", {}).keys()) + list(rule.get("set", {}).keys()):
            if q not in qs:
                errors.append("rules[%d]: refers to unknown question '%s'" % (i, q))
        if not rule.get("when") or not rule.get("set"):
            errors.append("rules[%d]: needs both 'when' and 'set'" % i)
    has_choice = any(spec.get("type") == "choice" for spec in qs.values())
    if len(qs) > 1 and has_choice and not preset.get("rules"):
        warns.append("a choice question plus other questions and no rules: Jev answers each question alone. Add a rule if two answers can contradict (e.g. 'affiliate_only' vs 'vendor_pitch').")
    return errors, warns


def cmd_lint(args):
    preset = load_preset(args.preset)
    errors, warns = lint_preset(preset)
    print("preset: %s" % preset["_path"])
    for e in errors:
        print("  ERROR  " + e)
    for w in warns:
        print("  warn   " + w)
    if not errors and not warns:
        print("  clean")
    sys.exit(1 if errors else 0)


def run_items(preset, items, args):
    if LOCAL:
        local_ready()
    key = "" if LOCAL else api_key()
    errors, _ = lint_preset(preset)
    if errors:
        die("preset has errors, run `jev.py lint --preset %s` first:\n  " % args.preset + "\n  ".join(errors))
    questions = preset["questions"]
    model = LOCAL_MODEL if LOCAL else args.model or preset["model"]
    display = preset.get("display_fields") or []
    results = [None] * len(items)
    T0 = time.time()

    def one(idx):
        item = items[idx]
        row = {"_id": item.get("_id")}
        for f in display:
            if f in item:
                row[f] = item[f]
        if args.dry_run:
            row["_state"] = build_state(item, preset, args.max_chars)
            return idx, row
        try:
            out = decide(build_state(item, preset, args.max_chars), questions, model, key, timeout=args.timeout)
            flat = flatten_answers(out.get("answers", {}))
            row["_rules"] = apply_rules(flat, preset.get("rules", []))
            row.update(flat)
            row["_sure"] = is_sure(flat, questions, preset.get("thresholds", {}), args.threshold)
            row["_cost"] = out.get("usage", {}).get("cost")
            row["_latency_s"] = out.get("_latency_s")
        except Exception as e:
            row["_error"] = str(e)
        return idx, row

    live = None if args.dry_run else live_start(args.cmd, preset, len(items), model)
    order = range(len(items))
    if LOCAL:  # one at a time, items sharing a long field back to back so Ollama reuses their prefix
        order = sorted(order, key=lambda i: local_state(build_state(items[i], preset, args.max_chars)))
    with ThreadPoolExecutor(max_workers=1 if LOCAL else max(1, args.concurrency)) as ex:
        for fut in as_completed([ex.submit(one, i) for i in order]):
            idx, row = fut.result()
            results[idx] = row
            live_write(live, dict(live_row(row, display), t="d", at=int(time.time() * 1000)))
    wall = time.time() - T0
    ok = [r for r in results if "_error" not in r and not args.dry_run]
    cost = sum(r.get("_cost") or 0 for r in ok)
    lat = [r["_latency_s"] for r in ok if r.get("_latency_s")]
    errs = [r for r in results if "_error" in r]
    sys.stderr.write(
        "[jev] %d items · %.1fs wall · %s mean latency · $%.4f · %d errors · sure %d / unsure %d\n"
        % (len(results), wall, ("%.2fs" % (sum(lat) / len(lat))) if lat else "n/a", cost, len(errs),
           sum(1 for r in ok if r.get("_sure")), sum(1 for r in ok if not r.get("_sure")))
    )
    for r in errs[:5]:
        sys.stderr.write("[jev]   error on %s: %s\n" % (r.get("_id"), r["_error"][:160]))
    live_write(live, {"t": "end", "at": int(time.time() * 1000), "wall_s": round(wall, 2), "cost": cost, "errors": len(errs)})
    return results


def write_rows(rows, path, as_csv=False):
    if path == "-" or not path:
        fh = sys.stdout
        close = False
    else:
        fh = open(path, "w", encoding="utf-8", newline="")
        close = True
    try:
        if as_csv:
            keys = []
            for r in rows:
                for k in r.keys():
                    if k not in keys and not k.endswith("_probs") and not k.endswith("_legend") and k != "_state":
                        keys.append(k)
            w = csv.DictWriter(fh, fieldnames=keys, extrasaction="ignore")
            w.writeheader()
            for r in rows:
                w.writerow({k: (json.dumps(v) if isinstance(v, (list, dict)) else v) for k, v in r.items()})
        else:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    finally:
        if close:
            fh.close()


def cmd_ask(args):
    preset = load_preset(args.preset)
    items = load_items(args.input)
    if args.limit:
        items = items[: args.limit]
    rows = run_items(preset, items, args)
    write_rows(rows, args.out, as_csv=args.csv)


def cmd_route(args):
    preset = load_preset(args.preset)
    items = load_items(args.input)
    if args.limit:
        items = items[: args.limit]
    rows = run_items(preset, items, args)
    base = args.out or "jev-route"
    if base.endswith(".jsonl"):
        base = base[:-6]
    sure = [r for r in rows if r.get("_sure")]
    unsure = [r for r in rows if not r.get("_sure")]
    write_rows(sure, base + ".sure.jsonl")
    write_rows(unsure, base + ".unsure.jsonl")
    # Hand the unsure items back with their full state so Claude can read them without a second fetch.
    by_id = {it["_id"]: it for it in items}
    with open(base + ".unsure.items.jsonl", "w", encoding="utf-8") as fh:
        for r in unsure:
            it = dict(by_id.get(r["_id"], {}))
            it["_jev"] = {k: v for k, v in r.items() if not k.startswith("_") or k in ("_rules", "_error")}
            fh.write(json.dumps(it, ensure_ascii=False) + "\n")
    print("sure:   %d  -> %s.sure.jsonl" % (len(sure), base))
    print("unsure: %d  -> %s.unsure.jsonl  (+ %s.unsure.items.jsonl with full text for Claude)" % (len(unsure), base, base))
    # Label distribution on the sure side, so the operator sees what auto-routing would do.
    for q, spec in preset["questions"].items():
        if spec.get("type") == "choice":
            counts = {}
            for r in sure:
                counts[r.get(q)] = counts.get(r.get(q), 0) + 1
            print("  %s (sure): %s" % (q, ", ".join("%s=%d" % kv for kv in sorted(counts.items(), key=lambda kv: -kv[1]))))


def cmd_gate(args):
    """Approve / block / review one action. Exit 0 approve, 1 block, 2 review.

    With --hook, read Claude Code's PreToolUse JSON from stdin and print the hook decision JSON.
    On any failure the hook prints nothing and exits 0, which leaves Claude Code's normal permission
    prompt in place. A gate must never auto-approve on error.
    """
    preset = load_preset(args.preset)
    hook_mode = args.hook
    if LOCAL:  # a small local model is no judge for auto-approving tool calls
        sys.stderr.write("[jev gate] Local only is on (Switchboard Lab); leaving the normal permission prompt in place\n")
        sys.exit(0 if hook_mode else 2)
    if hook_mode and not env_key():
        sys.stderr.write("[jev gate] OPENROUTER_API_KEY not set; leaving the normal permission prompt in place\n")
        sys.exit(0)
    try:
        if hook_mode:
            raw = sys.stdin.read()
            hook_in = json.loads(raw) if raw.strip() else {}
            tools = [t.strip() for t in (args.tools or "Bash").split(",") if t.strip()]
            tool = hook_in.get("tool_name", "")
            if tool not in tools:
                return  # not gated, normal flow
            state = {
                "tool": tool,
                "tool_input": json.dumps(hook_in.get("tool_input", {}))[: args.max_chars],
                "cwd": hook_in.get("cwd", os.getcwd()),
            }
            if args.task:
                state["task"] = args.task
        else:
            if not args.state:
                die("gate needs --state '{...}' or --hook")
            state = json.loads(args.state)
        key = api_key()
        out = decide(state, preset["questions"], args.model or preset["model"], key, timeout=args.timeout)
        flat = flatten_answers(out.get("answers", {}))
        apply_rules(flat, preset.get("rules", []))
        checks = {q: flat.get(q) for q, s in preset["questions"].items() if s.get("type") == "noul"}
        if not checks:
            die("gate presets must use noul questions (each one is a condition that must hold)")
        vals = list(checks.values())
        if all(v is not None and v >= args.approve for v in vals):
            decision, code = "allow", 0
        elif any(v is not None and v <= args.block for v in vals):
            decision, code = "deny", 1
        else:
            decision, code = "ask", 2
        reason = "jev: " + ", ".join("%s=%.2f" % (k, v if v is not None else -1) for k, v in checks.items())
        if os.path.isdir(LIVE_DIR):
            live_write(os.path.join(LIVE_DIR, "gate.jsonl"), {"t": "gate", "at": int(time.time() * 1000), "tool": state.get("tool"),
                       "cwd": os.path.basename(str(state.get("cwd", ""))), "decision": decision, "checks": checks,
                       "cost": out.get("usage", {}).get("cost"), "_latency_s": out.get("_latency_s")})
        if hook_mode:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": decision, "permissionDecisionReason": reason}}))
            sys.exit(0)
        print(json.dumps({"decision": decision, "checks": checks, "reason": reason, "cost": out.get("usage", {}).get("cost"), "latency_s": out.get("_latency_s")}, indent=2))
        sys.exit(code)
    except SystemExit:
        raise
    except Exception as e:
        if hook_mode:
            sys.stderr.write("[jev gate] %s (falling through to the normal permission prompt)\n" % e)
            sys.exit(0)
        die("gate failed: %s" % e)


def cmd_match(args):
    """Pairwise checks. Items carry two sides (default fields: a, b). Preset should be noul questions."""
    preset = load_preset(args.preset)
    items = load_items(args.input)
    if args.limit:
        items = items[: args.limit]
    rows = run_items(preset, items, args)
    write_rows(rows, args.out, as_csv=args.csv)


def cmd_tune(args):
    """Sweep confidence thresholds for one choice/score question against a truth file.

    results: JSONL from `ask` (needs _id, Q, Q_conf).  truth: JSONL/JSON/CSV with _id and Q (the right label).
    Prints, per threshold: coverage (share of items auto-decided) and precision (share of those that were right).
    """
    res = {r["_id"]: r for r in load_items(args.results)}
    truth = {t["_id"]: t for t in load_items(args.truth)}
    q = args.question
    pairs = []
    for i, t in truth.items():
        r = res.get(i)
        if r is None or q not in r or (q + "_conf") not in r:
            continue
        pairs.append((float(r[q + "_conf"]), str(r[q]) == str(t.get(q))))
    if not pairs:
        die("no overlapping _id between results and truth for question %s" % q)
    n = len(pairs)
    print("question: %s   items with truth: %d   overall accuracy: %.1f%%" % (q, n, 100.0 * sum(1 for _, ok in pairs if ok) / n))
    print("%-10s %-10s %-10s %-10s" % ("threshold", "coverage", "precision", "auto-wrong"))
    best = None
    for t10 in range(50, 100, 5):
        t = t10 / 100.0
        auto = [ok for c, ok in pairs if c >= t]
        cov = len(auto) / n
        prec = (sum(1 for ok in auto if ok) / len(auto)) if auto else 0.0
        wrong = len(auto) - sum(1 for ok in auto if ok)
        print("%-10.2f %-9.1f%% %-9.1f%% %d" % (t, cov * 100, prec * 100, wrong))
        if prec >= args.target and (best is None or cov > best[1]):
            best = (t, cov, prec)
    if best:
        print("\nrecommend: threshold %.2f  -> auto-decides %.0f%% of items at %.1f%% precision (target %.0f%%)" % (best[0], best[1] * 100, best[2] * 100, args.target * 100))
        print("write it into the preset:  \"thresholds\": {\"%s\": %.2f}" % (q, best[0]))
    else:
        print("\nno threshold reaches %.0f%% precision. Rewrite the criteria for '%s' (run lint) before trusting auto-routing." % (args.target * 100, q))


def cmd_bench(args):
    a = {r["_id"]: r for r in load_items(args.a)}
    b = {r["_id"]: r for r in load_items(args.b)}
    ids = [i for i in a if i in b]
    if not ids:
        die("no overlapping _id between the two result files")
    qs = [q.strip() for q in args.questions.split(",") if q.strip()]
    print("items compared: %d" % len(ids))
    print("%-20s %-10s %s" % ("question", "agree", "disagreements (id: a vs b)"))
    for q in qs:
        agree = [i for i in ids if str(a[i].get(q)) == str(b[i].get(q))]
        dis = [i for i in ids if i not in set(agree)]
        sample = "; ".join("%s: %s vs %s" % (i, a[i].get(q), b[i].get(q)) for i in dis[:6])
        print("%-20s %-10s %s" % (q, "%d/%d (%.1f%%)" % (len(agree), len(ids), 100.0 * len(agree) / len(ids)), sample))
    ca = sum(float(a[i].get("_cost") or 0) for i in ids)
    cb = sum(float(b[i].get("_cost") or 0) for i in ids)
    if ca or cb:
        print("cost: a=$%.4f  b=$%.4f" % (ca, cb))


# ----------------------------------------------------------------------------
# CLI
# ----------------------------------------------------------------------------
def add_run_args(p):
    p.add_argument("--preset", required=True, help="preset name (searched in preset dirs) or a path to a .json")
    p.add_argument("--input", required=True, help="items file: .json array, .jsonl, .csv, or - for stdin")
    p.add_argument("--out", default="-", help="output path (.jsonl default, .csv with --csv). Default stdout")
    p.add_argument("--csv", action="store_true", help="write CSV instead of JSONL")
    p.add_argument("--threshold", type=float, default=0.7, help="default confidence bar for choice/score questions (preset thresholds override; a preset threshold of 0 makes that question informational, never blocking _sure)")
    p.add_argument("--concurrency", type=int, default=8, help="parallel requests (Jev handles 8 comfortably)")
    p.add_argument("--max-chars", type=int, default=8000, help="truncate each string field in state to this many chars")
    p.add_argument("--limit", type=int, default=0, help="only run the first N items")
    p.add_argument("--model", default=None, help="override model (default from preset, typesafe/jev-1.13)")
    p.add_argument("--timeout", type=int, default=60)
    p.add_argument("--dry-run", action="store_true", help="show the state each item would send, no API calls")


def main():
    ap = argparse.ArgumentParser(prog="jev.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", help="key, credits, model uptime, one live call").set_defaults(fn=cmd_status)
    sub.add_parser("presets", help="list presets on this machine").set_defaults(fn=cmd_presets)

    p = sub.add_parser("lint", help="static checks on a preset")
    p.add_argument("--preset", required=True)
    p.set_defaults(fn=cmd_lint)

    p = sub.add_parser("ask", help="run a preset over items")
    add_run_args(p)
    p.set_defaults(fn=cmd_ask)

    p = sub.add_parser("route", help="ask, then split sure / unsure")
    add_run_args(p)
    p.set_defaults(fn=cmd_route)

    p = sub.add_parser("match", help="pairwise checks (items carry both sides)")
    add_run_args(p)
    p.set_defaults(fn=cmd_match)

    p = sub.add_parser("gate", help="approve / block / review one action")
    p.add_argument("--preset", default="tool-gate")
    p.add_argument("--state", default=None, help="JSON object describing the action")
    p.add_argument("--hook", action="store_true", help="read Claude Code PreToolUse JSON from stdin, print hook decision JSON")
    p.add_argument("--tools", default="Bash", help="comma list of tool names to gate in --hook mode")
    p.add_argument("--task", default=None, help="what the agent is supposed to be doing (improves the serves_task check)")
    p.add_argument("--approve", type=float, default=0.9)
    p.add_argument("--block", type=float, default=0.1)
    p.add_argument("--model", default=None)
    p.add_argument("--timeout", type=int, default=20)
    p.add_argument("--max-chars", type=int, default=4000)
    p.set_defaults(fn=cmd_gate)

    p = sub.add_parser("tune", help="pick a confidence threshold from labelled data")
    p.add_argument("--results", required=True)
    p.add_argument("--truth", required=True)
    p.add_argument("--question", required=True)
    p.add_argument("--target", type=float, default=0.95, help="precision you require on auto-decided items")
    p.set_defaults(fn=cmd_tune)

    p = sub.add_parser("bench", help="agreement between two result files")
    p.add_argument("--a", required=True)
    p.add_argument("--b", required=True)
    p.add_argument("--questions", required=True, help="comma list of question keys")
    p.set_defaults(fn=cmd_bench)

    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
