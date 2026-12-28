#!/usr/bin/env python3
"""Write an App Store Connect .p8 from a base64 secret.

Reads APP_STORE_CONNECT_API_KEY_P8_BASE64 and writes KEY_PATH.
Whitespace, including the 76-character line wraps from `base64 -i`, is
removed before decoding. The key material is never printed.
"""
import base64
import os
import re
import sys
from pathlib import Path


def decode_p8(encoded: str) -> bytes:
    cleaned = re.sub(r"\s+", "", encoded)
    if not cleaned:
        raise ValueError("empty")
    return base64.b64decode(cleaned, validate=True)


def main() -> int:
    encoded = os.environ.get("APP_STORE_CONNECT_API_KEY_P8_BASE64", "")
    dest = os.environ.get("KEY_PATH", "")
    if not dest:
        print("KEY_PATH is not set.", file=sys.stderr)
        return 1
    try:
        data = decode_p8(encoded)
    except Exception:
        print("APP_STORE_CONNECT_API_KEY_P8_BASE64 is not valid base64.", file=sys.stderr)
        return 1
    if not data.startswith(b"-----BEGIN PRIVATE KEY-----"):
        print(
            "APP_STORE_CONNECT_API_KEY_P8_BASE64 did not decode to a PEM private key.",
            file=sys.stderr,
        )
        return 1
    path = Path(dest)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
