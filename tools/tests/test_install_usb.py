# SPDX-License-Identifier: GPL-2.0-or-later
"""Tests of the USB installer, with the bar replaced by a stub.

Nothing here runs curl or opens a connection: `install()` and `main()` are
given a stand-in for `install_usb.request`, and `request()` itself is tested
with `subprocess.run` replaced.
"""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from support import APP_ID, SCRIPT, TinyApp

import install_usb
from install_usb import (
    HTTP_OK,
    QUICK_REQUEST_SECONDS,
    DeviceError,
    InstallLog,
    install,
    launch_path,
    request,
)

HOST = "bar.invalid"
INSTALL_KEY = "s3cret-install-key"

VERSION_PATH = "/api/version"
QUIT_PATH = "/api/apps/quit"
STAGE_PATH = "/api/apps/stage"
INSTALL_PATH = "/api/apps/install"
LAUNCH_PATH = "/api/apps/launch"


@dataclass
class Call:
    """One request the installer made of the bar."""

    host: str
    path: str
    method: str
    upload: Path | None
    timeout: int
    accept: tuple[str, ...]

    @property
    def endpoint(self) -> str:
        """The path without its query string."""
        return self.path.split("?")[0]


@dataclass
class FakeBar:
    """Stands in for `install_usb.request`, recording calls instead of sending them.

    A request for the endpoint named by `failing` is refused; `stage_reply` is
    the body returned for the upload.
    """

    failing: str | None = None
    stage_reply: bytes = json.dumps({"install_key": INSTALL_KEY}).encode()
    calls: list[Call] = field(default_factory=list)

    def request(
        self,
        host: str,
        path: str,
        *,
        method: str = "POST",
        upload: Path | None = None,
        timeout: int = QUICK_REQUEST_SECONDS,
        accept: tuple[str, ...] = (HTTP_OK,),
    ) -> tuple[bytes, float]:
        call = Call(host, path, method, upload, timeout, accept)
        self.calls.append(call)
        if call.endpoint == self.failing:
            raise DeviceError(f"Device returned HTTP 500 for {call.endpoint}")
        if call.endpoint == STAGE_PATH:
            return self.stage_reply, 12.5
        return b"{}", 0.25

    def endpoints(self) -> list[str]:
        """The endpoints requested so far, in order."""
        return [call.endpoint for call in self.calls]

    def call_to(self, endpoint: str) -> Call:
        """The one request made of `endpoint`."""
        (call,) = (call for call in self.calls if call.endpoint == endpoint)
        return call


def connect(monkeypatch: pytest.MonkeyPatch, bar: FakeBar) -> FakeBar:
    """Make the installer talk to `bar` instead of running curl."""
    monkeypatch.setattr(install_usb, "request", bar.request)
    return bar


@pytest.fixture
def bar(monkeypatch: pytest.MonkeyPatch) -> FakeBar:
    """A bar that accepts every request."""
    return connect(monkeypatch, FakeBar())


@pytest.fixture
def log(app: TinyApp) -> InstallLog:
    """An install log for the synthetic app, written beside it."""
    return InstallLog(app.root.parent / "logs" / "install.json", app.check())


def run_main(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Run the command against the synthetic app and return the path of its log."""
    output = app.root.parent / "install.json"
    monkeypatch.setattr(install_usb, "APP", app.root)
    monkeypatch.setattr("sys.argv", ["install_usb.py", "--host", HOST, "--output", str(output)])
    install_usb.main()
    return output


def run_failing_main(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> tuple[str, Path]:
    """Run the command expecting it to stop; return its message and the log's path."""
    with pytest.raises(SystemExit) as stopped:
        run_main(app, monkeypatch)
    return str(stopped.value), app.root.parent / "install.json"


# install(): what is asked of the bar


def test_install_makes_its_requests_in_order(app: TinyApp, bar: FakeBar, log: InstallLog) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.endpoints() == [VERSION_PATH, QUIT_PATH, STAGE_PATH, INSTALL_PATH, LAUNCH_PATH]
    assert {call.host for call in bar.calls} == {HOST}


def test_install_only_reads_the_version_with_get(
    app: TinyApp, bar: FakeBar, log: InstallLog
) -> None:
    install(HOST, app.package, APP_ID, log)

    assert [call.method for call in bar.calls] == ["GET", "POST", "POST", "POST", "POST"]


def test_staging_and_installing_get_half_an_hour(
    app: TinyApp, bar: FakeBar, log: InstallLog
) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.call_to(STAGE_PATH).timeout == 1800
    assert bar.call_to(INSTALL_PATH).timeout == 1800


def test_quick_requests_get_ten_seconds(app: TinyApp, bar: FakeBar, log: InstallLog) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.call_to(VERSION_PATH).timeout == 10
    assert bar.call_to(QUIT_PATH).timeout == 10
    assert bar.call_to(LAUNCH_PATH).timeout == 10


def test_quit_accepts_409_from_a_bar_with_no_app_running(
    app: TinyApp, bar: FakeBar, log: InstallLog
) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.call_to(QUIT_PATH).accept == ("200", "409")


def test_only_quit_accepts_409(app: TinyApp, bar: FakeBar, log: InstallLog) -> None:
    install(HOST, app.package, APP_ID, log)

    others = [call for call in bar.calls if call.endpoint != QUIT_PATH]
    assert {call.accept for call in others} == {("200",)}


def test_only_staging_uploads_the_package(app: TinyApp, bar: FakeBar, log: InstallLog) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.call_to(STAGE_PATH).upload == app.package
    assert [call.upload for call in bar.calls if call.endpoint != STAGE_PATH] == [None] * 4


def test_install_request_carries_the_key_from_staging(
    app: TinyApp, bar: FakeBar, log: InstallLog
) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.call_to(INSTALL_PATH).path == f"{INSTALL_PATH}?install_key={INSTALL_KEY}"


def test_launch_request_names_the_app(app: TinyApp, bar: FakeBar, log: InstallLog) -> None:
    install(HOST, app.package, APP_ID, log)

    assert bar.call_to(LAUNCH_PATH).path == f"{LAUNCH_PATH}?app_id={APP_ID}"


def test_launch_path_escapes_the_app_id() -> None:
    assert launch_path("a b&c") == "/api/apps/launch?app_id=a+b%26c"


# The log


def test_log_of_a_finished_install_has_the_summary_and_timings(
    app: TinyApp, bar: FakeBar, log: InstallLog
) -> None:
    summary = app.check()

    install(HOST, app.package, APP_ID, log)

    assert json.loads(log.path.read_text()) == {
        **summary,
        "complete": True,
        "phase": "running",
        "stageSeconds": 12.5,
        "installSeconds": 0.25,
        "launchSeconds": 0.25,
    }


def test_log_is_not_written_before_the_bar_has_been_stopped(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch, log: InstallLog
) -> None:
    connect(monkeypatch, FakeBar(failing=QUIT_PATH))

    with pytest.raises(DeviceError):
        install(HOST, app.package, APP_ID, log)

    assert not log.path.exists()
    assert log.fields["phase"] == "verified"


def test_install_key_is_not_in_the_log(app: TinyApp, bar: FakeBar, log: InstallLog) -> None:
    install(HOST, app.package, APP_ID, log)

    assert INSTALL_KEY not in log.path.read_text()
    assert INSTALL_KEY not in json.dumps(log.fields)


# main(): the command


def test_command_installs_and_logs_a_complete_run(
    app: TinyApp, bar: FakeBar, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = run_main(app, monkeypatch)

    record = json.loads(output.read_text())
    assert record["complete"] is True
    assert record["phase"] == "running"
    assert record["version"] == app.check()["version"]
    assert "elapsedSeconds" in record
    assert "error" not in record
    assert bar.call_to(STAGE_PATH).upload == app.package


def test_command_never_prints_or_logs_the_install_key(
    app: TinyApp,
    bar: FakeBar,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    output = run_main(app, monkeypatch)

    printed = capsys.readouterr()
    assert bar.call_to(INSTALL_PATH).path.endswith(INSTALL_KEY)
    assert INSTALL_KEY not in output.read_text()
    assert INSTALL_KEY not in printed.out
    assert INSTALL_KEY not in printed.err


def test_failed_install_records_the_phase_and_error(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    connect(monkeypatch, FakeBar(failing=INSTALL_PATH))

    message, output = run_failing_main(app, monkeypatch)

    record = json.loads(output.read_text())
    assert (
        message == "Install failed while installing: Device returned HTTP 500 for " + INSTALL_PATH
    )
    assert record["phase"] == "installing"
    assert record["error"] == "Device returned HTTP 500 for " + INSTALL_PATH
    assert record["complete"] is False
    assert "elapsedSeconds" in record


def test_failed_install_leaves_the_install_key_out_of_the_log(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    connect(monkeypatch, FakeBar(failing=INSTALL_PATH))

    message, output = run_failing_main(app, monkeypatch)

    assert INSTALL_KEY not in message
    assert INSTALL_KEY not in output.read_text()
    assert INSTALL_KEY not in capsys.readouterr().out


def test_failed_staging_records_the_staging_phase(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    connect(monkeypatch, FakeBar(failing=STAGE_PATH))

    message, output = run_failing_main(app, monkeypatch)

    assert "Install failed while staging" in message
    assert json.loads(output.read_text())["phase"] == "staging"


def test_failed_launch_records_the_launching_phase(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    connect(monkeypatch, FakeBar(failing=LAUNCH_PATH))

    message, output = run_failing_main(app, monkeypatch)

    assert "Install failed while launching" in message
    assert json.loads(output.read_text())["phase"] == "launching"


def test_failed_install_relaunches_the_app_that_was_installed(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    bar = connect(monkeypatch, FakeBar(failing=INSTALL_PATH))

    run_failing_main(app, monkeypatch)

    assert bar.endpoints()[-3:] == [INSTALL_PATH, VERSION_PATH, LAUNCH_PATH]
    assert bar.calls[-1].path == f"{LAUNCH_PATH}?app_id={APP_ID}"


def test_unreadable_staging_reply_is_recorded_and_raised(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    bar = connect(monkeypatch, FakeBar(stage_reply=b"{}"))
    output = app.root.parent / "install.json"

    with pytest.raises(KeyError):
        run_main(app, monkeypatch)

    record = json.loads(output.read_text())
    assert record["phase"] == "staging"
    assert "install_key" in record["error"]
    assert INSTALL_PATH not in bar.endpoints()


def test_command_does_not_contact_the_bar_when_the_package_check_fails(
    app: TinyApp, bar: FakeBar, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.files[SCRIPT] = b"x" * 256_001
    app.pack()

    message, output = run_failing_main(app, monkeypatch)

    assert message.startswith("Package check failed: ")
    assert bar.calls == []
    assert not output.exists()


# request(): one curl invocation


@dataclass
class FakeCurl:
    """Stands in for `subprocess.run`, answering as curl would."""

    stdout: bytes = b'{"ok":true}\n200'
    stderr: bytes = b""
    returncode: int = 0
    commands: list[list[str]] = field(default_factory=list)

    def run(self, command: list[str], **options: object) -> subprocess.CompletedProcess[bytes]:
        assert command[0] == "curl"
        self.commands.append(command)
        return subprocess.CompletedProcess(command, self.returncode, self.stdout, self.stderr)


def stub_curl(monkeypatch: pytest.MonkeyPatch, curl: FakeCurl) -> FakeCurl:
    """Make `request()` hand its command to `curl` instead of running it."""
    monkeypatch.setattr(subprocess, "run", curl.run)
    return curl


def test_request_returns_the_body_without_the_status(monkeypatch: pytest.MonkeyPatch) -> None:
    stub_curl(monkeypatch, FakeCurl(stdout=b'{"install_key":"k"}\n200'))

    body, seconds = request(HOST, STAGE_PATH)

    assert body == b'{"install_key":"k"}'
    assert seconds >= 0


def test_request_passes_its_timeouts_to_curl(monkeypatch: pytest.MonkeyPatch) -> None:
    curl = stub_curl(monkeypatch, FakeCurl())

    request(HOST, INSTALL_PATH + "?install_key=k", timeout=1800)

    (command,) = curl.commands
    assert command[command.index("--max-time") + 1] == "1800"
    assert command[command.index("--connect-timeout") + 1] == "3"
    assert command[command.index("-X") + 1] == "POST"
    assert command[-1] == f"http://{HOST}{INSTALL_PATH}?install_key=k"


def test_request_uploads_a_file_as_binary(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    curl = stub_curl(monkeypatch, FakeCurl())
    package = tmp_path / "app.tgz"

    request(HOST, STAGE_PATH, upload=package)

    (command,) = curl.commands
    assert command[command.index("--data-binary") + 1] == f"@{package}"
    assert "Content-Type: application/octet-stream" in command


def test_request_without_upload_sends_no_body(monkeypatch: pytest.MonkeyPatch) -> None:
    curl = stub_curl(monkeypatch, FakeCurl())

    request(HOST, VERSION_PATH, method="GET")

    (command,) = curl.commands
    assert "--data-binary" not in command
    assert command[command.index("-X") + 1] == "GET"


def test_request_accepts_a_listed_409(monkeypatch: pytest.MonkeyPatch) -> None:
    stub_curl(monkeypatch, FakeCurl(stdout=b"no app is running\n409"))

    body, _ = request(HOST, QUIT_PATH, accept=("200", "409"))

    assert body == b"no app is running"


def test_request_refuses_a_409_that_is_not_listed(monkeypatch: pytest.MonkeyPatch) -> None:
    stub_curl(monkeypatch, FakeCurl(stdout=b"busy\n409"))

    with pytest.raises(DeviceError, match="Device returned HTTP 409 for /api/apps/quit"):
        request(HOST, QUIT_PATH)


def test_request_error_leaves_out_the_query_string(monkeypatch: pytest.MonkeyPatch) -> None:
    stub_curl(monkeypatch, FakeCurl(stdout=b"\n500"))

    with pytest.raises(DeviceError) as refused:
        request(HOST, f"{INSTALL_PATH}?install_key={INSTALL_KEY}")

    assert str(refused.value) == "Device returned HTTP 500 for /api/apps/install"


def test_request_reports_a_bar_that_does_not_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    stub_curl(monkeypatch, FakeCurl(stdout=b"", stderr=b"curl: (28) timed out\n", returncode=28))

    with pytest.raises(DeviceError) as unreachable:
        request(HOST, f"{INSTALL_PATH}?install_key={INSTALL_KEY}")

    assert str(unreachable.value) == (
        "No reply from the bar for /api/apps/install: curl: (28) timed out"
    )
