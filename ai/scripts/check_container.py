"""Offline smoke check for the installed image, running as its normal non-root user."""

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main():
    if os.getuid() == 0:
        raise RuntimeError("The AI image must run as a non-root user")
    if Path("/app/.env").exists() or Path("/build").exists():
        raise RuntimeError("The runtime must not contain source credentials or build context")
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "syncwrite_ai.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "8001",
            "--workers",
            "1",
        ],
        env={**os.environ, "ACCESS_MODE": "backend", "HISTORY_STORE": "memory"},
    )
    try:
        deadline = time.monotonic() + 20
        while True:
            try:
                with urlopen("http://127.0.0.1:8001/health", timeout=1) as response:
                    assert json.load(response)["backend_auth"] == "required"
                break
            except URLError:
                if process.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError("The AI image did not become healthy") from None
                time.sleep(0.1)
        try:
            with urlopen(Request("http://127.0.0.1:8001/v1/session", method="POST"), timeout=2):
                raise RuntimeError("An anonymous production session must be rejected")
        except HTTPError as error:
            assert error.code == 401
        print("AI image: non-root startup, health and authentication boundary passed.")
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


if __name__ == "__main__":
    main()
