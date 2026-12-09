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


def read_binding(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    if not isinstance(data, dict):
        raise ValueError("Muse 旁聊绑定文件格式有误。")
    return verified_url(data.get("muse_url"))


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


def main():
    parser = ArgumentParser(description="查询或首次绑定当前 Codex 聊天的 Muse 旁聊。")
    parser.add_argument("muse_url", nargs="?", help="首次绑定的 Muse 旁聊正式链接")
    args = parser.parse_args()
    try:
        path = binding_path()
        url = read_binding(path) if args.muse_url is None else bind_once(path, args.muse_url)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps({"muse_url": url}, ensure_ascii=False))


if __name__ == "__main__":
    main()
