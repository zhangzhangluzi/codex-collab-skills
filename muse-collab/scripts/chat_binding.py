from argparse import ArgumentParser
import json
import os
from pathlib import Path
import re
import tempfile
from uuid import UUID


MUSE_THREAD_URL = re.compile(
    r"https://muse\.ai/thread/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
)
MUSE_REQUEST_ID = re.compile(r"M-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*")


def binding_path():
    thread_id = os.environ.get("CODEX_THREAD_ID")
    if not thread_id:
        raise ValueError("当前运行环境未提供 CODEX_THREAD_ID。")
    chat_id = str(UUID(thread_id))
    return Path.home() / ".codex" / "muse-collab" / "bindings" / f"{chat_id}.json"


def verified_url(value):
    if not isinstance(value, str) or MUSE_THREAD_URL.fullmatch(value) is None:
        raise ValueError("需要已核验的 Muse 旁聊正式链接。")
    return value


def read_record(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    if not isinstance(data, dict):
        raise ValueError("Muse 旁聊绑定文件格式有误。")
    verified_url(data.get("muse_url"))
    return data


def read_binding(path):
    record = read_record(path)
    return record["muse_url"] if record is not None else None


def request_id(value):
    if not isinstance(value, str) or MUSE_REQUEST_ID.fullmatch(value) is None:
        raise ValueError("需要以 M- 开头的完整 Muse 请求编号。")
    return value


def binding_history(record):
    history = record.get("history", [])
    if not isinstance(history, list):
        raise ValueError("Muse 旁聊绑定历史格式有误。")
    for entry in history:
        if not isinstance(entry, dict):
            raise ValueError("Muse 旁聊绑定历史格式有误。")
        verified_url(entry.get("old_muse_url"))
        request_id(entry.get("old_request_id"))
        verified_url(entry.get("new_muse_url"))
        request_id(entry.get("verified_request_id"))
    return history


def bind_once(path, muse_url):
    url = verified_url(muse_url)
    path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as directory:
        staging = Path(directory) / "binding.json"
        staging.write_text(json.dumps({"muse_url": url}) + "\n", encoding="utf-8")
        staging.chmod(0o600)
        try:
            os.link(staging, path)
        except FileExistsError:
            current = read_binding(path)
            if current != url:
                raise ValueError(f"当前 Codex 聊天已有 Muse 旁聊绑定。原链接为 {current}")
    return url


def rebind(path, old_url, old_id, new_url, verified_id):
    import fcntl

    entry = {
        "old_muse_url": verified_url(old_url),
        "old_request_id": request_id(old_id),
        "new_muse_url": verified_url(new_url),
        "verified_request_id": request_id(verified_id),
    }
    if old_url == new_url:
        raise ValueError("旧旁聊和已核验旁聊必须是不同的会话。")

    # Keep the expected-URL check and history update under the same lock.
    directory = os.open(path.parent, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        record = read_record(path)
        if record is None:
            raise ValueError("当前 Codex 聊天还没有 Muse 旁聊绑定。")
        history = binding_history(record)
        current = record["muse_url"]
        if current == new_url and history and history[-1] == entry:
            return current
        if current != old_url:
            raise ValueError(f"当前绑定与给定旧链接不同。当前链接为 {current}")

        record["muse_url"] = new_url
        record["history"] = [*history, entry]
        with tempfile.TemporaryDirectory(dir=path.parent) as staging_dir:
            staging = Path(staging_dir) / "binding.json"
            staging.write_text(json.dumps(record) + "\n", encoding="utf-8")
            staging.chmod(0o600)
            os.replace(staging, path)
        return new_url
    finally:
        os.close(directory)


def main():
    parser = ArgumentParser(description="查询、首次绑定或修复当前 Codex 聊天的 Muse 旁聊。")
    parser.add_argument("muse_url", nargs="?", help="首次绑定的 Muse 旁聊正式链接")
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--history", action="store_true", help="只读查询当前链接与改绑记录")
    options.add_argument(
        "--rebind", nargs=4, metavar=("旧链接", "旧编号", "已核验链接", "已核验编号"),
        help="修复已在网页确认失效的绑定，并保留原记录（macOS 和 Linux）",
    )
    args = parser.parse_args()
    if args.muse_url and (args.history or args.rebind):
        parser.error("首次绑定、历史查询和修复请分别执行。")
    try:
        path = binding_path()
        if args.history:
            record = read_record(path) or {"muse_url": None}
            result = {"muse_url": record["muse_url"], "history": binding_history(record)}
        elif args.rebind:
            result = {"muse_url": rebind(path, *args.rebind)}
        elif args.muse_url is not None:
            result = {"muse_url": bind_once(path, args.muse_url)}
        else:
            result = {"muse_url": read_binding(path)}
    except (ImportError, OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
