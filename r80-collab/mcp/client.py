"""Minimal local stdio client for cold-start and recovery checks."""

import json, sys, subprocess, select
from pathlib import Path


def call(args, cmd=None, env=None, tool="collaborate"):
    cmd = cmd or [
        sys.executable,
        "-I",
        "-B",
        str(Path(__file__).with_name("server.py")),
    ]
    with subprocess.Popen(
        cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0, env=env
    ) as p:

        def rpc(n, method, params):
            line = dict(jsonrpc="2.0", method=method, params=params)
            if n:
                line["id"] = n
            p.stdin.write((json.dumps(line) + "\n").encode())
            if n:
                if not select.select([p.stdout], [], [], 12)[0]:
                    raise TimeoutError()
                r = json.loads(p.stdout.readline())
                if r["id"] != n:
                    raise ValueError("id")
                return r["result"]

        try:
            start = rpc(
                1,
                "initialize",
                dict(
                    protocolVersion="2025-06-18",
                    capabilities={},
                    clientInfo=dict(name="r80-check", version="1"),
                ),
            )
            assert start["serverInfo"]["name"] == "r80_collab"
            rpc(None, "notifications/initialized", {})
            assert rpc(2, "tools/list", {})["tools"][0]["name"] == "collaborate"
            res = rpc(3, "tools/call", dict(name=tool, arguments=args))
            if res.get("isError"):
                raise ValueError(res["content"][0]["text"])
            return json.loads(res["content"][0]["text"])
        finally:
            p.stdin.close()
            try:
                p.wait(timeout=3)
            except subprocess.TimeoutExpired:
                p.terminate()


if __name__ == "__main__":
    print(json.dumps(call(json.load(sys.stdin)), ensure_ascii=False))
