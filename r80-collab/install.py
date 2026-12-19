"""Install R80, or switch a standard existing installation to this release."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import tomllib

VERSION = "0.9.1"
NAME = "r80_collab"
RUNTIME = ("server.py", "r80Policy.js", "r80Driver.js", "r80Batch.js", "r80Terminal.js")
source = Path(__file__).resolve().parent / "mcp"
home = Path.home() / ".codex"
root = home / "collab-r80"
dest = root / ("app-" + VERSION)
config = home / "config.toml"


def check(ok, reason):
    if not ok:
        raise SystemExit(reason)


def backup():
    db = root / "state.sqlite"
    check(not db.is_symlink(), "Unsafe ledger")
    if not db.exists():
        return
    until = time.monotonic() + 8
    def limit(*args):
        if time.monotonic() > until:
            raise TimeoutError("Ledger busy. No configuration change.")
    with tempfile.TemporaryDirectory(dir=root) as folder:
        copy = Path(folder) / "backup.sqlite"
        src = sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=.5)
        try:
            out = sqlite3.connect(copy)
            try:
                src.backup(out, pages=256, progress=limit, sleep=.05)
                check(out.execute("PRAGMA integrity_check").fetchone() == ("ok",), "Backup failed")
            finally:
                out.close()
        finally:
            src.close()
        copy.chmod(0o600)
        target = root / ("before-" + VERSION + "-" + str(time.time_ns()) + ".sqlite")
        os.link(copy, target)
        print("Private ledger snapshot:", target.name)


def stage():
    if dest.exists():
        check(all(not (dest / file).is_symlink() and (dest / file).is_file() and
                  (dest / file).read_bytes() == (source / file).read_bytes() for file in RUNTIME),
              "Version directory differs. No overwrite.")
        return
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        folder = Path(tmp) / "runtime"
        folder.mkdir(mode=0o700)
        for file in RUNTIME:
            shutil.copyfile(source / file, folder / file)
        folder.rename(dest)


def smoke(command):
    req = dict(jsonrpc="2.0", id=1, method="tools/call", params=dict(name="assess",arguments={}))
    data = subprocess.check_output(command, input=json.dumps(req).encode()+b"\n", timeout=8)
    result = json.loads(json.loads(data)["result"]["content"][0]["text"])
    check(result["version"] == VERSION and result["sent"] is False, "Cold start failed")


def upgrade(before, raw):
    entry = before.get("mcp_servers", {}).get(NAME, {})
    args = entry.get("args", [])
    check(len(args)==3 and args[:2]==["-I","-B"] and "command" in entry, "Expected standard R80 registration")
    previous = Path(args[-1])
    check(previous.parent.parent == root and previous.name == "server.py" and
          previous.is_file() and not previous.is_symlink() and not previous.parent.is_symlink(),
          "Expected standard R80 path")
    version = re.fullmatch(r"app-(\d+)\.(\d+)\.(\d+)", previous.parent.name)
    check(version and tuple(map(int, version.groups())) <= tuple(map(int, VERSION.split("."))),
          "Unsupported version or downgrade")
    target = str(dest / "server.py")
    check(raw.count(str(previous).encode()) == 1, "Ambiguous entry")
    candidate = raw.replace(str(previous).encode(), target.encode())
    args[-1] = target
    check(tomllib.loads(candidate.decode()) == before, "Unexpected config difference")
    stage()
    smoke([entry["command"], *args])
    if candidate == raw:
        print("Already installed", VERSION)
        return
    backup()
    with tempfile.TemporaryDirectory(dir=home) as tmp:
        new = Path(tmp) / "config.toml"
        with new.open("xb") as f:
            f.write(candidate)
            f.flush()
            os.fsync(f.fileno())
        new.chmod(config.stat().st_mode & 0o600)
        check(not config.is_symlink() and config.read_bytes()==raw, "Config changed during upgrade")
        os.replace(new, config)
    check(config.read_bytes() == candidate, "Verify MCP configuration")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--upgrade", action="store_true")
    args = parser.parse_args()
    check(Path(os.environ.get("CODEX_HOME") or home).resolve()==home.resolve(), "Default CODEX_HOME required")
    check(not config.is_symlink() and not root.is_symlink() and not dest.is_symlink(), "Unsafe path")
    raw = config.read_bytes() if config.exists() else b""
    before = tomllib.loads(raw.decode())
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    check(not root.stat().st_mode & 0o077, "Private data directory required")
    if args.upgrade:
        upgrade(before, raw)
    else:
        check(NAME not in before.get("mcp_servers", {}) and not dest.exists(),
              "Existing install. Use --upgrade for a standard R80 registration.")
        stage()
        cmd = [sys.executable, "-I", "-B", str(dest / "server.py")]
        smoke(cmd)
        subprocess.run(["codex", "mcp", "add", NAME, "--", *cmd], check=True, timeout=20)
        after = tomllib.loads(config.read_text())
        entry = after["mcp_servers"].pop(NAME)
        if not after.get("mcp_servers") and "mcp_servers" not in before:
            after.pop("mcp_servers", None)
        check(before == after and [entry["command"], *entry["args"]] == cmd, "Verify MCP config")
    print(VERSION, "config unchanged outside r80_collab")


if __name__ == "__main__":
    main()
