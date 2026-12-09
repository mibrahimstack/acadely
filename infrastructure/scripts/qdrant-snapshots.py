"""Back up or restore every Qdrant collection as snapshots, streamed as a tar archive.

Runs inside the ai-engine container, which can reach Qdrant and has its API key.
infrastructure/scripts/backup.sh and restore.sh copy it in and run it:
    python /tmp/qdrant-snapshots.py backup  > qdrant.tar
    python /tmp/qdrant-snapshots.py restore < qdrant.tar
"""

import io
import os
import sys
import tarfile

try:  # the ai-engine image ships httpx2 (services/ai-engine/pyproject.toml)
    import httpx2 as httpx
except ImportError:
    import httpx  # type: ignore[no-redef]

BASE = os.environ.get("QDRANT_URL", "http://qdrant:6333").rstrip("/")
HEADERS = (
    {"api-key": os.environ["QDRANT_API_KEY"]}
    if os.environ.get("QDRANT_API_KEY")
    else {}
)


def call(method: str, path: str, **kw: object) -> httpx.Response:
    res = httpx.request(method, f"{BASE}{path}", headers=HEADERS, timeout=600, **kw)  # type: ignore[arg-type]
    res.raise_for_status()
    return res


def backup(out: io.BufferedWriter) -> None:
    names = [
        c["name"] for c in call("GET", "/collections").json()["result"]["collections"]
    ]
    with tarfile.open(fileobj=out, mode="w|") as tar:
        for name in names:
            snap = call("POST", f"/collections/{name}/snapshots?wait=true").json()[
                "result"
            ]["name"]
            data = call("GET", f"/collections/{name}/snapshots/{snap}").content
            info = tarfile.TarInfo(f"{name}.snapshot")
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
            call("DELETE", f"/collections/{name}/snapshots/{snap}")
            print(f"qdrant: {name} ({len(data)} bytes)", file=sys.stderr)


def restore(inp: io.BufferedReader) -> None:
    with tarfile.open(fileobj=inp, mode="r|") as tar:
        for member in tar:
            f = tar.extractfile(member)
            if f is None or not member.name.endswith(".snapshot"):
                continue
            name = member.name.removesuffix(".snapshot")
            call(
                "POST",
                f"/collections/{name}/snapshots/upload?priority=snapshot&wait=true",
                files={"snapshot": (member.name, f.read())},
            )
            print(f"qdrant: restored {name}", file=sys.stderr)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "backup":
        backup(sys.stdout.buffer)  # type: ignore[arg-type]
    elif mode == "restore":
        restore(sys.stdin.buffer)  # type: ignore[arg-type]
    else:
        sys.exit("usage: qdrant-snapshots.py backup|restore")
