import io, json, os, subprocess, sys, tempfile, unittest
from contextlib import redirect_stderr
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jev

QS = {
    "appeal": {"type": "score", "instructions": "How likely?", "criteria": ["No.", "Maybe.", "Yes."]},
    "reason": {"type": "choice", "instructions": "Why?", "criteria": {"clearer": "Easier to read.", "none": "No reason."}},
    "ok": {"type": "noul", "instructions": "Is it fine?"},
}


def tok(t, alts):
    return {"token": t, "logprob": 0.0, "top_logprobs": [{"token": a, "logprob": l} for a, l in alts]}


class OllamaQueue(unittest.TestCase):
    def holder(self, d, pid, model):
        with open(os.path.join(d, "%d.json" % pid), "w") as f:
            json.dump({"pid": pid, "model": model, "job": "MiroFish sim"}, f)
        return os.path.join(d, "%d.json" % pid)

    def test_waits_for_another_model_and_drops_dead_holders(self):
        d = tempfile.mkdtemp()
        dead = subprocess.Popen(["true"])
        dead.wait()
        stale = self.holder(d, dead.pid, "qwen3-mirofish")
        live = self.holder(d, os.getppid(), "qwen3-mirofish")
        huge = self.holder(d, 10 ** 20, "qwen3-mirofish")
        said = []
        mine = jev.ollama_slot("qwen3:4b", "Jev ask", folder=d, say=said.append, sleep=lambda s: os.remove(live))
        self.assertFalse(os.path.exists(stale) or os.path.exists(huge))
        self.assertEqual(len(said), 1)
        self.assertIn("is running qwen3-mirofish", said[0])
        with open(mine) as f:
            self.assertEqual(json.load(f)["model"], "qwen3:4b")
        jev.release_slot(mine)
        self.assertEqual(os.listdir(d), ["queue.lock"])

    def test_same_model_shares_the_slot(self):
        d = tempfile.mkdtemp()
        self.holder(d, os.getppid(), "qwen3:4b")
        never = lambda s: self.fail("waited behind the same model")
        jev.release_slot(jev.ollama_slot("qwen3:4b", "Jev ask", folder=d, sleep=never))


class LocalOnly(unittest.TestCase):
    def test_switch_is_on_unless_lab_saved_it_off(self):
        d = tempfile.mkdtemp()
        self.assertTrue(jev.local_only(d))
        with open(os.path.join(d, "profiles.json"), "w") as f:
            json.dump({"localOnly": False, "profiles": []}, f)
        self.assertFalse(jev.local_only(d))
        with open(os.path.join(d, "profiles.json"), "w") as f:
            f.write("[]")
        self.assertTrue(jev.local_only(d))

    def test_answers_keep_jev_shape(self):
        lp = [tok("b", [("b", -0.1), (" c", -2.5), ("B", -3.0), ("z", -1.0)]), tok(" ", []),
              tok(" a", [(" a", -0.2), (" b", -1.8)]), tok(" b", [(" b", -0.05), (" a", -3.0)])]
        a = jev.local_answers(lp, QS)
        self.assertEqual(a["appeal"]["type"], "score")
        self.assertAlmostEqual(sum(a["appeal"]["probabilities"].values()), 1.0, places=3)
        self.assertTrue(1.0 < a["appeal"]["score"] < 1.2)  # mostly b, a little c, z ignored
        self.assertEqual(a["reason"]["choice"], "clearer")
        self.assertLess(a["ok"]["noul"], 0.1)
        flat = jev.flatten_answers(a)
        self.assertEqual(set(flat) >= {"appeal", "appeal_conf", "reason", "reason_conf", "ok"}, True)
        with self.assertRaises(RuntimeError):
            jev.local_answers(lp[:1], QS)

    def test_prompt_letters_every_answer(self):
        p = jev.local_prompt(QS)
        self.assertIn("   c) Yes.", p)
        self.assertIn("   b) No reason.", p)

    def test_local_decide_never_calls_openrouter(self):
        urls = []
        fake = {"logprobs": [tok("a", [("a", 0.0)]), tok(" a", [(" a", 0.0)]), tok(" a", [(" a", 0.0)])]}
        with mock.patch.object(jev, "LOCAL", True), mock.patch.object(jev, "post_json", lambda url, *a: urls.append(url) or fake):
            out = jev.decide({"option": "x", "persona": "y"}, QS, jev.DEFAULT_MODEL, "")
        self.assertEqual(out["usage"]["cost"], 0)
        self.assertEqual(urls, [jev.LOCAL_URL + "/api/chat"])

    def test_the_model_leaves_soon_while_memory_is_low(self):
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, "memory.json")
            self.assertEqual(jev.keep_alive(1000, f), "5m")
            for text, want in (('{"low": true, "at": 900000}', "20s"), ('{"low": true, "at": 600000}', "5m"), ('{"low": false, "at": 900000}', "5m"), ("[]", "5m"), ("{broken", "5m")):
                with open(f, "w") as fh:
                    fh.write(text)
                self.assertEqual(jev.keep_alive(1000, f), want, text)

    def test_gate_leaves_the_prompt_in_place(self):
        args = mock.Mock(preset="tool-gate", hook=True)
        with mock.patch.object(jev, "LOCAL", True), mock.patch.object(jev, "load_preset", lambda p: {"questions": {}}), redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as e:
                jev.cmd_gate(args)
        self.assertEqual(e.exception.code, 0)


if __name__ == "__main__":
    unittest.main()
