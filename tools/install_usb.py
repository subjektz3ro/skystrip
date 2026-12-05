# SPDX-License-Identifier: GPL-2.0-or-later
"""Install the built app on a BUSY Bar, waiting as long as the bar needs.

The package is large, because it carries every pre-rendered animation, and the
bar takes minutes to unpack and install it: longer than the request timeout of
the official CLI's `busy-cli app install`. This tool does the same install
through the bar's HTTP API, allowing the two slow steps half an hour each:

1. verify the archive with `tools/check_package.py`;
2. stop the running app, so the bar is idle during the upload;
3. upload ("stage") the archive, install the staged copy and launch it.

Progress is written to the `--output` file as JSON after every step, so an
interrupted run shows how far it got. If a step fails, the app that was
installed before, which staging leaves in place, is launched again.

    npm run install:usb -- --host <bar address> --output <log file>

The tool is named for the usual case, a bar on its USB network link, but
`--host` takes any address the bar answers on.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import time
from pathlib import Path
from urllib.parse import urlencode

from check_package import APP, Manifest, Summary, check_package

# The firmware unpacks the upload, then installs by copying the unpacked tree.
# Either can take minutes, so staging and installing get a long allowance.
SLOW_REQUEST_SECONDS = 1800
QUICK_REQUEST_SECONDS = 10
CONNECT_SECONDS = 3

HTTP_OK = "200"
# The bar's reply to "quit" when no app is running.
HTTP_CONFLICT = "409"


class DeviceError(RuntimeError):
    """The bar could not be reached or refused a request."""


class InstallLog:
    """The JSON record of an install, rewritten on disk as the install advances."""

    def __init__(self, path: Path, package_summary: Summary) -> None:
        self.path = path
        self.fields: dict[str, object] = {**package_summary, "complete": False, "phase": "verified"}

    def record(self, **fields: object) -> None:
        """Add or replace fields and write the record to disk."""
        self.fields.update(fields)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.fields, indent=2) + "\n")


def request(
    host: str,
    path: str,
    *,
    method: str = "POST",
    upload: Path | None = None,
    timeout: int = QUICK_REQUEST_SECONDS,
    accept: tuple[str, ...] = (HTTP_OK,),
) -> tuple[bytes, float]:
    """Send one request to the bar and return its reply body and the seconds it took.

    Raises DeviceError if the bar cannot be reached or answers with a status
    that is not in `accept`. The message leaves out the query string, which
    can carry the install key.
    """
    endpoint = path.split("?")[0]
    command = ["curl", "-sS", "--connect-timeout", str(CONNECT_SECONDS)]
    command += ["--max-time", str(timeout), "-X", method, "-w", "\n%{http_code}"]
    if upload is not None:
        command += ["-H", "Content-Type: application/octet-stream"]
        command += ["--data-binary", f"@{upload}"]
    command.append(f"http://{host}{path}")

    started = time.monotonic()
    response = subprocess.run(command, capture_output=True, check=False)
    seconds = round(time.monotonic() - started, 3)
    if response.returncode != 0:
        reason = response.stderr.decode(errors="replace").strip()
        raise DeviceError(f"No reply from the bar for {endpoint}: {reason}")
    body, status = response.stdout.rsplit(b"\n", 1)
    if status.decode() not in accept:
        raise DeviceError(f"Device returned HTTP {status.decode()} for {endpoint}")
    return body, seconds


def launch_path(app_id: str) -> str:
    """Return the API path that launches the app with the given id."""
    return "/api/apps/launch?" + urlencode({"app_id": app_id})


def install(host: str, package: Path, app_id: str, log: InstallLog) -> None:
    """Stage, install and launch the package, recording each phase in the log."""
    print("Stopping the previous app before the large upload...", flush=True)
    request(host, "/api/version", method="GET")
    request(host, "/api/apps/quit", accept=(HTTP_OK, HTTP_CONFLICT))

    log.record(phase="staging")
    print("Staging verified package...", flush=True)
    body, stage_seconds = request(
        host, "/api/apps/stage", upload=package, timeout=SLOW_REQUEST_SECONDS
    )
    # The key authorises installing this upload. It is used once, here, and is
    # deliberately kept out of the log.
    install_key: str = json.loads(body)["install_key"]

    log.record(phase="installing", stageSeconds=stage_seconds)
    print("Staged; installing...", flush=True)
    _, install_seconds = request(
        host,
        "/api/apps/install?" + urlencode({"install_key": install_key}),
        timeout=SLOW_REQUEST_SECONDS,
    )

    log.record(phase="launching", installSeconds=install_seconds)
    print("Installed; launching...", flush=True)
    _, launch_seconds = request(host, launch_path(app_id))
    log.record(phase="running", complete=True, launchSeconds=launch_seconds)


def relaunch_installed_app(host: str, app_id: str) -> None:
    """After a failed install, try to start the app that is still installed."""
    try:
        # A request that timed out here may still be running on the bar. Ask
        # for the version first, so a busy bar is not sent another change.
        request(host, "/api/version", method="GET")
        request(host, launch_path(app_id))
    except (DeviceError, OSError):
        # The install has already failed; that failure is the one to report.
        pass


def main() -> None:
    """Verify the package, install it on the bar and record the outcome."""
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("--host", required=True, help="address of the bar, with a port if needed")
    parser.add_argument("--output", type=Path, required=True, help="JSON file to log progress to")
    args = parser.parse_args()

    summary = check_package(APP)
    manifest: Manifest = json.loads((APP / "src/appmeta/manifest.json").read_text())
    package = APP / "dist" / (manifest["id"] + ".tgz")
    log = InstallLog(args.output, summary)

    started = time.monotonic()
    try:
        install(args.host, package, manifest["id"], log)
        print(json.dumps(log.fields), flush=True)
    except Exception as error:
        log.record(error=str(error))
        relaunch_installed_app(args.host, manifest["id"])
        if isinstance(error, DeviceError):
            raise SystemExit(f"Install failed while {log.fields['phase']}: {error}") from error
        raise
    finally:
        log.record(elapsedSeconds=round(time.monotonic() - started, 3))


if __name__ == "__main__":
    main()
