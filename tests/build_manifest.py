#!/usr/bin/env python3
"""같이 테트리스 빌드 매니페스트 생성기

  python3 tests/build_manifest.py [--build 20261225-0420]

하는 일
  1. src/** · api/** 의 모든 파일을 훑어 배포 목록을 만든다.
  2. src/config.js 의 BUILD 상수와 version.json(v·files)을 맞춘다.
  3. sw.js 의 ASSETS(src/** 포함) · API_FILES(api/** 포함, 캐시 금지 목록) · CACHE_VERSION 을 다시 채운다.
  4. 빠짐없이 들어갔는지 검증한다(tests/deploy.py 도 같은 검증을 한 번 더 한다).
"""
import argparse
import datetime
from datetime import timezone
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

ROOT_FILES = [
    "index.html", "sw.js", "manifest.webmanifest", "version.json",
    "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "favicon.ico",
    "og-image.png",
]
API_EXTRA = ["package.json"]


def walk(prefix, exts=(".js",)):
    out = []
    base = os.path.join(ROOT, prefix)
    for dp, _dn, fns in os.walk(base):
        for fn in fns:
            if exts and not fn.endswith(exts):
                continue
            rel = os.path.relpath(os.path.join(dp, fn), ROOT).replace(os.sep, "/")
            out.append(rel)
    out.sort()
    return out


def manifest():
    src = walk("src")
    api = walk("api")
    root = [f for f in ROOT_FILES if f != "version.json"]
    files = root + ["version.json"] + api + API_EXTRA + src
    return {"root": root + ["version.json"], "src": src, "api": api, "files": files}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--build", default="")
    a = ap.parse_args()
    m = manifest()
    build = a.build.strip()
    if not build:
        now = datetime.datetime.now(timezone.utc) + datetime.timedelta(hours=9)
        build = now.strftime("%Y%m%d-%H%M")

    # 1) src/config.js BUILD
    cfg = os.path.join(ROOT, "src", "config.js")
    s = open(cfg, encoding="utf-8").read()
    s2, n = re.subn(r"export const BUILD = '[^']*';", "export const BUILD = '%s';" % build, s)
    if n != 1:
        sys.exit("BUILD constant not found in src/config.js")
    open(cfg, "w", encoding="utf-8").write(s2)

    # 2) version.json
    ver = {
        "v": build,
        "built": datetime.datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "files": m["files"],
    }
    with open(os.path.join(ROOT, "version.json"), "w", encoding="utf-8") as f:
        json.dump(ver, f, ensure_ascii=False, indent=1)

    # 3) sw.js
    swp = os.path.join(ROOT, "sw.js")
    sw = open(swp, encoding="utf-8").read()
    sw = re.sub(r"const CACHE_VERSION = '[^']*';", "const CACHE_VERSION = 'together-tetris-%s';" % build, sw, count=1)
    assets = m["root"] + ["./" + f for f in m["src"]]
    apif = ["./" + f for f in m["api"]]
    def arr(items, per=4):
        lines = []
        for i in range(0, len(items), per):
            lines.append("  " + ", ".join("'%s'" % x for x in items[i:i + per]))
        return "[\n" + ",\n".join(lines) + "\n]"
    a0 = sw.index("// <assets:begin>")
    a1 = sw.index("// <assets:end>") + len("// <assets:end>")
    block = ("// <assets:begin>\n// (tests/build_manifest.py 가 자동 생성 — src/**, api/** 를 빠짐없이 포함)\n"
             "const ASSETS = " + arr(assets) + ";\n"
             "const API_FILES = " + arr(apif) + ";\n"
             "// <assets:end>")
    sw = sw[:a0] + block + sw[a1:]
    open(swp, "w", encoding="utf-8").write(sw)

    # 4) 검증
    for f in m["src"]:
        assert ("./" + f) in sw, "sw.js ASSETS missing " + f
    for f in m["api"]:
        assert ("./" + f) in sw, "sw.js API_FILES missing " + f
    print("build:", build)
    print("root:", len(m["root"]), "src:", len(m["src"]), "api:", len(m["api"]), "total:", len(m["files"]))
    for f in m["files"]:
        print("  -", f)


if __name__ == "__main__":
    main()
