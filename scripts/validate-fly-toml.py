#!/usr/bin/env python3
"""Check fly.toml with the stdlib TOML parser. Does not call flyctl or use a token."""

import sys
import tomllib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
text = (root / "fly.toml").read_text()
data = tomllib.loads(text)

errors = []


def check(ok: bool, message: str) -> None:
    if not ok:
        errors.append(message)


check(data.get("app") == "nine-lock", "app must be nine-lock")
check(data.get("primary_region") == "fra", "primary_region must be fra")
check("ams" in text, "comment the ams region alternative")
check("in-memory" in text or "in memory" in text, "note in-memory rooms")
check("kill_signal" in text, "note graceful shutdown")

env = data.get("env") or {}
check(env.get("PORT") == "3000", "PORT must be 3000")
check(env.get("NODE_ENV") == "production", "NODE_ENV must be production")
check(env.get("PUBLIC_HOST") == "nine-lock.fly.dev", "PUBLIC_HOST must be nine-lock.fly.dev")
check("WEB_ORIGIN" not in env, "do not set WEB_ORIGIN in fly.toml; derive it from PUBLIC_HOST")
check("VAPID" not in text, "do not commit VAPID material")

http = data.get("http_service") or {}
check(http.get("internal_port") == 3000, "internal_port must be 3000")
check(http.get("force_https") is True, "force_https must be true")
check(http.get("auto_stop_machines") == "off", "auto_stop_machines must be the string off")
check(http.get("auto_start_machines") is True, "auto_start_machines must be true")
check(http.get("min_machines_running") == 1, "min_machines_running must be 1")
concurrency = http.get("concurrency") or {}
check(concurrency.get("type") == "connections", "concurrency type must be connections")
checks = http.get("checks") or []
check(any(item.get("path") == "/health" and item.get("method") == "GET" for item in checks), "HTTP check on /health")

vm = data.get("vm") or []
check(bool(vm), "[[vm]] is required")
if vm:
    check(vm[0].get("memory") == "512mb", "vm memory must be 512mb")
    check(vm[0].get("cpu_kind") == "shared", "vm cpu_kind must be shared")
    check(vm[0].get("cpus") == 1, "vm cpus must be 1")

dockerfile = (root / "Dockerfile").read_text()
for needle in (
    "node:24-bookworm-slim",
    "npm ci",
    "npm run build",
    "npm prune --omit=dev",
    "USER node",
    "NODE_ENV=production",
):
    check(needle in dockerfile, f"Dockerfile missing {needle}")

if errors:
    print("\n".join(errors), file=sys.stderr)
    sys.exit(1)
print("fly.toml ok")
