#!/usr/bin/env python3
"""together-tetris Vercel production deploy via REST API (token from $VERCEL_TOKEN env only)."""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

TOKEN = os.environ.get("VERCEL_TOKEN")
if not TOKEN:
    sys.exit("VERCEL_TOKEN missing")
TEAM = "team_NzHwF5GhzmjWso1YEpnsPrln"
PROJECT_NAME = os.environ.get("PROJECT_NAME", "together-tetris")
ROOT = "/workspace/products/together-tetris"

ROOT_FILES = [
    # 정적 사이트 (셸 + PWA 에셋)
    "index.html", "sw.js", "manifest.webmanifest", "version.json",
    "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "favicon.ico",
    "og-image.png",
    # 서버리스 API 의존성
    "package.json",
]


def walk_js(prefix):
    out = []
    base = os.path.join(ROOT, prefix)
    for dp, _dn, fns in os.walk(base):
        for fn in fns:
            if fn.endswith(".js"):
                out.append(os.path.relpath(os.path.join(dp, fn), ROOT).replace(os.sep, "/"))
    return sorted(out)


def build_files():
    """src/** 와 api/** 를 디렉터리에서 직접 훑어 빠짐없이 배포 목록에 넣는다.
    version.json(files)·sw.js(ASSETS/API_FILES) 와 일치하는지도 검증한다."""
    src = walk_js("src")
    api = walk_js("api")
    if not src:
        sys.exit("no src/** modules found")
    if not api:
        sys.exit("no api/** files found")
    files = ROOT_FILES + api + src
    # version.json 검증
    with open(os.path.join(ROOT, "version.json"), encoding="utf-8") as f:
        ver = json.load(f)
    listed = set(ver.get("files") or [])
    expected = set(ROOT_FILES + api + src)
    missing = sorted(expected - listed)
    if missing:
        sys.exit("version.json files missing: %s (run tests/build_manifest.py)" % missing)
    extra = sorted(listed - expected)
    if extra:
        sys.exit("version.json lists files that will not be deployed: %s" % extra)
    # sw.js 검증: src/** 는 ASSETS(cache), api/** 는 API_FILES(network only) 에 있어야 한다
    sw = open(os.path.join(ROOT, "sw.js"), encoding="utf-8").read()
    miss_sw = [x for x in src if ("./" + x) not in sw]
    miss_api = [x for x in api if ("./" + x) not in sw]
    if miss_sw or miss_api:
        sys.exit("sw.js missing: %s" % (miss_sw + miss_api))
    if ("together-tetris-" + ver["v"]) not in sw:
        sys.exit("sw.js CACHE_VERSION is not build %s (run tests/build_manifest.py)" % ver["v"])
    return files, ver


FILES, VER = build_files()
FORBIDDEN_PREFIXES = ("tests/", "tools/", ".git/", "node_modules/")


def api(method, path, body=None):
    url = "https://api.vercel.com" + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": "Bearer " + TOKEN,
        "Content-Type": "application/json",
        "User-Agent": "together-tetris-deploy/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            raw = r.read().decode("utf-8", "replace")
            try:
                return r.status, json.loads(raw) if raw else {}
            except Exception:
                return r.status, {"raw": raw[:400]}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"raw": raw[:400]}


def main():
    bad = [f for f in FILES if any(f.startswith(p) for p in FORBIDDEN_PREFIXES)]
    if bad:
        sys.exit("refusing to deploy excluded paths: %s" % bad)
    files = []
    total_bytes = 0
    for f in FILES:
        with open(os.path.join(ROOT, f), "rb") as fh:
            raw = fh.read()
            files.append({"file": f, "data": base64.b64encode(raw).decode(), "encoding": "base64"})
            total_bytes += len(raw)
            print(f"  + {f} ({len(raw):,} bytes)")
    print(f"  total: {len(files)} files, {total_bytes:,} bytes (tests/ excluded) | build {VER.get('v')}")
    body = {
        "name": PROJECT_NAME,
        "target": "production",
        "files": files,
        "projectSettings": {
            "framework": None, "buildCommand": None, "installCommand": None,
            "outputDirectory": None, "devCommand": None,
        },
    }
    code, resp = api("POST", f"/v13/deployments?teamId={TEAM}&forceNew=1", body)
    if code >= 400:
        print("deploy request failed:", code, json.dumps(resp, ensure_ascii=False)[:600])
        sys.exit(1)
    dep_id = resp.get("id")
    print("deployment created:", dep_id, "| project:", (resp.get("project") or {}).get("name"), "| projectId:", (resp.get("project") or {}).get("id"))
    print("initial url:", resp.get("url"), "| readyState:", resp.get("readyState"), "| alias:", resp.get("alias"))
    if not dep_id:
        print(json.dumps(resp, ensure_ascii=False)[:800])
        sys.exit(1)

    for i in range(100):
        time.sleep(3)
        code, d = api("GET", f"/v13/deployments/{dep_id}?teamId={TEAM}")
        if code >= 400:
            print("poll error", code, json.dumps(d)[:300])
            continue
        rs = d.get("readyState")
        alias = d.get("alias") or []
        if i % 2 == 0 or rs in ("READY", "ERROR", "CANCELED"):
            print(f"  [{i}] readyState={rs} alias={alias}")
        if rs == "READY":
            print("READY:", json.dumps({
                "id": d.get("id"), "url": d.get("url"), "alias": alias,
                "projectId": d.get("projectId"), "target": d.get("target"),
                "aliasAssigned": d.get("aliasAssigned"), "inspectorUrl": d.get("inspectorUrl"),
                "createdAt": d.get("createdAt"),
            }, ensure_ascii=False))
            break
        if rs in ("ERROR", "CANCELED"):
            print("FAILED:", json.dumps(d, ensure_ascii=False)[:900])
            sys.exit(1)
    else:
        print("timeout waiting for READY")
        sys.exit(1)

    code, p = api("GET", f"/v9/projects/{PROJECT_NAME}?teamId={TEAM}")
    if code < 400:
        print("project:", p.get("name"), p.get("id"), "targets:", json.dumps(p.get("targets"), ensure_ascii=False)[:300])
    code, doms = api("GET", f"/v9/projects/{PROJECT_NAME}/domains?teamId={TEAM}")
    if code < 400:
        print("domains:", json.dumps([d.get("name") for d in doms.get("domains", [])], ensure_ascii=False))
    else:
        print("domains err:", code, json.dumps(doms)[:200])


if __name__ == "__main__":
    main()
