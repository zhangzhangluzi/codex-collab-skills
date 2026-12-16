from pathlib import Path
import subprocess, sys, shutil, tomllib

root = Path(__file__).resolve().parent / "mcp"
dest = Path.home() / ".codex/collab-r80/app-0.8.3"
f = Path.home() / ".codex/config.toml"
before = tomllib.loads(f.read_text()) if f.exists() else {}
name = "r80_collab"
if name in before.get("mcp_servers", {}) or dest.exists():
    raise SystemExit(
        "r80_collab or its install directory already exists. No overwrite."
    )
dest.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
if dest.parent.is_symlink() or dest.parent.stat().st_mode & 0o077:
    raise SystemExit("private data directory required")
dest.mkdir(mode=0o700)
for f1 in [
    "server.py",
    "r80Policy.js",
    "r80Driver.js",
    "r80Batch.js",
    "r80Terminal.js",
]:
    shutil.copy2(root / f1, dest / f1)
cmd = [sys.executable, "-I", "-B", str(dest / "server.py")]
subprocess.run(["codex", "mcp", "add", name, "--", *cmd], check=True)
after = tomllib.loads(f.read_text())
entry = after["mcp_servers"].pop(name)
if not after.get("mcp_servers") and "mcp_servers" not in before:
    after.pop("mcp_servers", None)
if before != after or [entry["command"], *entry["args"]] != cmd:
    raise SystemExit("Verify MCP config")
print("config unchanged outside r80_collab")
