import unittest, tempfile, os
from pathlib import Path
from client import call
from server import SITES


class Check(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.env = {"HOME": temp.name, "PATH": os.environ["PATH"]}
        self.urls = [
            "https://gemini.google.com/app/abc",
            "https://quick.aws.com/sn/account/123/start/chat?conversationId=a",
            "https://muse.ai/thread/abc",
        ]
        self.bind = dict(
            verified=True, urls=self.urls, anchors=[[c + "-x", c + "-y"] for c in SITES]
        )
        self.task = dict(
            run="t", rounds=[dict(body="short", expect="2,是")] * 2, approved=True
        )
        self.do("bind", **self.bind)

    def do(self, op, scope="test", **kw):
        return call(dict(op=op, scope=scope, **kw), env=self.env)

    def test_binding(self):
        for v in [
            dict(verified=False),
            dict(urls=self.urls[:1] + [self.urls[1] + "&state=q", self.urls[2]]),
        ]:
            with self.assertRaises(ValueError):
                self.do("bind", scope="other", **{**self.bind, **v})
        with self.assertRaises(ValueError):
            self.do("bind", **self.bind)
        with self.assertRaises(ValueError):
            self.do("plan", **dict(self.task, approved=False))
        self.assertIn("r80Policy", self.do("adapter")["source"])
        self.assertFalse((Path(self.env["HOME"]) / ".codex/skills").exists())

    def test_restart(self):
        p = self.do("plan", **self.task)
        self.assertEqual(len(p["steps"]), 2)
        for k in ["t", "other"]:
            with self.assertRaises(ValueError):
                self.do("plan", **dict(self.task, run=k))
        self.assertEqual(len(self.do("status", run="t")["pending"]), 6)
        for bad in [
            ["1,否", "match", 0],
            ["2,是", "absent", 1999],
            ["2,是", "wrong", 0],
        ]:
            with self.assertRaises(ValueError):
                self.do("settle", run="t", receipts={"G-t-1": bad})
        v = {
            c + "-t-" + str(n): ["2,是", "absent", 2500] for c in SITES for n in (1, 2)
        }
        x = v.pop("M-t-1")
        self.assertEqual(self.do("settle", run="t", receipts=v)["passed"], 2)
        v["M-t-1"] = x
        self.assertEqual(self.do("settle", run="t", receipts=v)["state"], "closed")
        self.assertEqual(self.do("profile")["anchors"][0][:2], ["G-t-2", "G-t-1"])
        with self.assertRaises(ValueError):
            self.do("plan", **self.task)
        self.do("plan", **dict(self.task, run="next"))

    def test_review(self):
        self.do("plan", run="free", rounds=[{"body": "short review"}], approved=True)
        v = {c + "-free-1": ["example", "match", 0] for c in SITES}
        with self.assertRaises(ValueError):
            self.do("settle", run="free", receipts=v)
        self.assertEqual(
            self.do("settle", run="free", receipts=v, reviewed=True)["state"], "closed"
        )

    def test_assess_without_scope_or_storage(self):
        with tempfile.TemporaryDirectory() as d:
            env = dict(HOME=d, PATH=os.environ["PATH"])
            r = call({}, env=env, tool="assess")
            self.assertEqual((r["state"], r["sent"]), ("ready", False))
            self.assertEqual(r["sites"], ["Gemini", "Quick", "Muse"])
            with self.assertRaises(ValueError):
                call({"approved": True}, env=env, tool="assess")
            self.assertFalse((Path(d) / ".codex").exists())

            for args, mode in [({}, "待命"), ({"intent":"build"}, "分工开发"),
                               ({"intent":"review","disputed":True}, "交叉验证"),
                               ({"intent":"speed","blocked":True}, "故障排查")]:
                self.assertEqual(call(args, env=env, tool="assess")["mode"], mode)
            self.assertFalse((Path(d) / ".codex").exists())
