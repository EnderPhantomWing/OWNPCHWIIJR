#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
检测 iJR Software 数据库是否有更新，并可写入 db_meta.json（供网页显示最后更新时间）。

用法:
    python scripts/check_update.py                # 仅检测；有更新时输出 update=true（供 GitHub Actions 使用）
    python scripts/check_update.py --write-meta   # 检测并写入/更新 db_meta.json

判断规则:
    读取各数据库的清单（如 https://www.ijrsoftware.com/json/db_cpus.json），
    拿到 {"release": 202612163, "url": "...", "version": 14, "size": 541}。
    按 release 数字大小判断新旧：远程 release > 本地 db_meta.json 中记录的 release，
    或本地 JSON 文件缺失，即视为需要更新。
"""

import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
META_PATH = DATA_DIR / "db_meta.json"

SOURCES = {
    "cpus": {
        "label": "CPU-L",
        "manifest": "https://www.ijrsoftware.com/json/db_cpus.json",
        "file": "cpus_db.json",
        "formatted": "cpus_db_formatted.json",
    },
    "gpus": {
        "label": "GPU-L",
        "manifest": "https://www.ijrsoftware.com/json/db_gpus.json",
        "file": "gpus_db.json",
        "formatted": "gpus_db_formatted.json",
    },
    "socs": {
        "label": "SoC-L",
        "manifest": "https://www.ijrsoftware.com/json/db_socs.json",
        "file": "socs_db.json",
        "formatted": "socs_db_formatted.json",
    },
}

UA = "Mozilla/5.0 (compatible; hwdb-updater/1.0)"


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def mtime_iso(path):
    ts = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
    return ts.strftime("%Y-%m-%dT%H:%M:%SZ")


def http_get(url, timeout=30, retries=3):
    last = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt < retries:
                time.sleep(2 * attempt)
    raise last


def fetch_manifests():
    out = {}
    for key, src in SOURCES.items():
        raw = http_get(src["manifest"])
        data = json.loads(raw.decode("utf-8"))
        if "release" not in data:
            raise ValueError("%s 清单缺少 release 字段: %r" % (src["manifest"], raw[:200]))
        out[key] = data
    return out


def load_meta():
    if META_PATH.exists():
        try:
            meta = json.loads(META_PATH.read_text(encoding="utf-8"))
            if isinstance(meta, dict) and isinstance(meta.get("sources"), dict):
                return meta
        except Exception as e:  # noqa: BLE001
            print("[warn] db_meta.json 解析失败，将按空记录处理: %s" % e, file=sys.stderr)
    return {"schema": 1, "updated_at": None, "checked_at": None, "sources": {}}


def local_release(meta, key):
    try:
        return int(meta.get("sources", {}).get(key, {}).get("release") or 0)
    except (TypeError, ValueError):
        return 0


def cmd_check(_args):
    manifests = fetch_manifests()
    meta = load_meta()
    changed = []
    lines = []

    print("%-6s %-12s %-12s %-9s %-7s %s" % ("db", "remote", "local", "version", "result", "local file"))
    for key, src in SOURCES.items():
        m = manifests[key]
        remote = int(m.get("release") or 0)
        local = local_release(meta, key)
        path = DATA_DIR / src["file"]
        missing = not path.exists()
        need = remote > local or missing
        if need:
            changed.append(key)
        if remote < local:
            result = "remote<local"
        elif remote == local and not missing:
            result = "up-to-date"
        elif missing:
            result = "missing-file"
        else:
            result = "NEW"
        print("%-6s %-12s %-12s %-9s %-7s %s (%s bytes)" % (
            key, remote, local or "-", m.get("version", "-"), result,
            path.name, path.stat().st_size if path.exists() else 0))
        lines.append("%s: remote=%s local=%s version=%s result=%s" % (
            key, remote, local or "-", m.get("version", "-"), result))

    update = bool(changed)
    print("\nupdate=%s changed=%s" % (str(update).lower(), ",".join(changed) or "-"))

    out_path = os.environ.get("GITHUB_OUTPUT")
    if out_path:
        with open(out_path, "a", encoding="utf-8") as f:
            f.write("update=%s\n" % ("true" if update else "false"))
            f.write("changed=%s\n" % (",".join(changed) or ""))
            for key in SOURCES:
                f.write("release_%s=%s\n" % (key, int(manifests[key].get("release") or 0)))

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        import io
        buf = io.StringIO()
        buf.write("### 数据库版本检测\n\n")
        buf.write("| 数据库 | 远程 release | 本地 release | 版本 | 结果 |\n|---|---|---|---|---|\n")
        for key in SOURCES:
            m = manifests[key]
            remote = int(m.get("release") or 0)
            local = local_release(meta, key)
            missing = not (DATA_DIR / SOURCES[key]["file"]).exists()
            if remote > local or missing:
                res = "**需要更新**"
            elif remote < local:
                res = "远程较旧，跳过"
            else:
                res = "无更新"
            buf.write("| %s | %s | %s | %s | %s |\n" % (
                SOURCES[key]["label"], remote, local or "-", m.get("version", "-"), res))
        buf.write("\n结论: %s\n" % ("检测到更新，继续下载解密。" if update else "全部为最新，工作流结束。"))
        with open(summary, "a", encoding="utf-8") as f:
            f.write(buf.getvalue())
    return 0


def cmd_write_meta(_args):
    manifests = fetch_manifests()
    meta = load_meta()
    old_sources = meta.get("sources", {})
    now = now_iso()
    sources = {}

    for key, src in SOURCES.items():
        m = manifests[key]
        release = int(m.get("release") or 0)
        prev = old_sources.get(key, {}) or {}
        try:
            prev_release = int(prev.get("release") or 0)
        except (TypeError, ValueError):
            prev_release = 0
        path = DATA_DIR / src["file"]

        if prev_release and release <= prev_release and prev.get("updated_at"):
            # 未变化：保留上次更新时间
            updated_at = prev["updated_at"]
        elif prev_release == 0 and path.exists():
            # 首次建立元数据：使用本地文件修改时间
            updated_at = mtime_iso(path)
        else:
            updated_at = now

        entry = {
            "label": src["label"],
            "manifest": src["manifest"],
            "release": release,
            "version": m.get("version"),
            "size": m.get("size"),
            "url": m.get("url"),
            "file": src["file"],
            "path": "data/" + src["file"],
            "bytes": path.stat().st_size if path.exists() else 0,
            "updated_at": updated_at,
        }
        sources[key] = entry
        print("%-6s release=%-12s version=%-4s bytes=%-10s updated_at=%s%s" % (
            key, release, entry["version"], entry["bytes"], updated_at,
            "  (changed)" if (prev_release and release > prev_release) else ""))

    updated_at = max(s["updated_at"] for s in sources.values())
    meta = {
        "schema": 1,
        "updated_at": updated_at,
        "checked_at": now,
        "sources": sources,
    }
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    META_PATH.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("wrote %s" % META_PATH)
    return 0


def main():
    ap = argparse.ArgumentParser(description="iJR 数据库 release 版本检测 / 写入 db_meta.json")
    ap.add_argument("--write-meta", action="store_true", help="把最新清单与更新时间写入 db_meta.json")
    args = ap.parse_args()
    try:
        if args.write_meta:
            return cmd_write_meta(args)
        return cmd_check(args)
    except Exception as e:  # noqa: BLE001
        print("[!] 检测失败: %s: %s" % (type(e).__name__, e), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
