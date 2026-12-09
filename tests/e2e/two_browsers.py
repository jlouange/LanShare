#!/usr/bin/env python3
"""
End-to-end test: two browser pages connect to each other the way two people
would, by copying codes between them, and then run the speed test.

Run it with:
    pip install playwright && python3 tests/e2e/two_browsers.py

Set CHROME_PATH to use an installed Chrome instead of Playwright's own browser.

Note: both pages run on this one computer, so this proves the *code* works.
It cannot tell you whether *your Wi-Fi* allows devices to talk to each other;
that is what the real two-device test is for.
"""

import os
import socket
import subprocess
import sys
import time
from contextlib import closing, contextmanager
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

WEB_DIR = Path(__file__).resolve().parents[2] / "web"
SCREENSHOT_DIR = Path(os.environ.get("SCREENSHOT_DIR", "/tmp"))
STEP_TIMEOUT_MS = 30_000


# ---------------------------------------------------------------- setup

def find_free_port() -> int:
    with closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextmanager
def serve_web_folder():
    """Serve the web/ folder on a free port for the duration of the test."""
    port = find_free_port()
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(WEB_DIR)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        time.sleep(0.5)
        yield f"http://127.0.0.1:{port}/"
    finally:
        server.terminate()


def launch_browser(playwright):
    options = {
        "headless": True,
        # Chrome hides local addresses behind random ".local" names for privacy,
        # which cannot be looked up inside a sandbox. Turn that off for the test.
        "args": ["--no-sandbox", "--disable-features=WebRtcHideLocalIpsWithMdns"],
    }
    chrome_path = os.environ.get("CHROME_PATH") or (
        "/usr/bin/google-chrome" if Path("/usr/bin/google-chrome").exists() else None
    )
    if chrome_path:
        options["executable_path"] = chrome_path
    return playwright.chromium.launch(**options)


def open_page(context, url: str, errors: list[str], name: str) -> Page:
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(f"{name}: {error}"))
    page.goto(url)
    return page


# ---------------------------------------------------------------- the story

def exchange_codes(page_a: Page, page_b: Page) -> None:
    """Device A starts, Device B joins, codes are copied across by hand."""
    page_a.click("#role-host")
    expect(page_a.locator("#host-offer")).to_have_value(
        __import__("re").compile(r"^LS1\."), timeout=STEP_TIMEOUT_MS
    )
    offer_code = page_a.input_value("#host-offer")

    page_b.click("#role-join")
    page_b.fill("#join-offer", offer_code)
    page_b.click("#join-reply")
    expect(page_b.locator("#join-answer")).to_have_value(
        __import__("re").compile(r"^LS1\."), timeout=STEP_TIMEOUT_MS
    )
    answer_code = page_b.input_value("#join-answer")

    page_a.fill("#host-answer", answer_code)
    page_a.click("#host-connect")


def check_connected(page: Page, name: str) -> None:
    expect(page.locator("#step-result")).to_be_visible(timeout=STEP_TIMEOUT_MS)
    expect(page.locator("#latency")).not_to_have_text("checking…", timeout=STEP_TIMEOUT_MS)
    expect(page.locator("#route")).not_to_have_text("checking…", timeout=STEP_TIMEOUT_MS)
    print(f"  {name}: route   = {page.inner_text('#route')}")
    print(f"  {name}: latency = {page.inner_text('#latency')}")
    print(f"  {name}: verdict = {page.inner_text('#verdict-headline')}")


def run_speed_test(page_a: Page, page_b: Page) -> None:
    page_a.select_option("#test-size", "32")
    page_a.click("#run-speed")
    for page in (page_a, page_b):
        expect(page.locator("#speed-result")).to_contain_text("MB/s", timeout=STEP_TIMEOUT_MS)
    print(f"  sender  : speed = {page_a.inner_text('#speed-result')}")
    print(f"  receiver: speed = {page_b.inner_text('#speed-result')}")


def check_bad_codes(context, url: str, errors: list[str]) -> None:
    """Mistakes people will really make should give clear messages."""
    page = open_page(context, url, errors, "bad-codes")
    page.click("#role-join")

    page.fill("#join-offer", "hello, this is not a code")
    page.click("#join-reply")
    expect(page.locator("#error-headline")).to_contain_text("LS1", timeout=STEP_TIMEOUT_MS)
    print(f"  not a code     -> {page.inner_text('#error-headline')}")

    page.fill("#join-offer", "LS1.abc")
    page.click("#join-reply")
    expect(page.locator("#error-headline")).to_contain_text("damaged", timeout=STEP_TIMEOUT_MS)
    print(f"  cut-off code   -> {page.inner_text('#error-headline')}")
    page.close()


def check_wrong_half(context, url: str, errors: list[str]) -> None:
    """Pasting a reply code where a starting code belongs is explained."""
    page_a = open_page(context, url, errors, "wrong-half-a")
    page_a.click("#role-host")
    expect(page_a.locator("#host-offer")).to_have_value(
        __import__("re").compile(r"^LS1\."), timeout=STEP_TIMEOUT_MS
    )
    page_a.fill("#host-answer", page_a.input_value("#host-offer"))  # wrong: a starting code
    page_a.click("#host-connect")
    expect(page_a.locator("#error-headline")).to_contain_text("starting code", timeout=STEP_TIMEOUT_MS)
    print(f"  wrong half     -> {page_a.inner_text('#error-headline')}")
    page_a.close()


# ---------------------------------------------------------------- main

def main() -> int:
    errors: list[str] = []
    with serve_web_folder() as url, sync_playwright() as playwright:
        browser = launch_browser(playwright)
        context = browser.new_context(viewport={"width": 720, "height": 900})

        print("1. Two devices connect by exchanging codes")
        page_a = open_page(context, url, errors, "A")
        page_b = open_page(context, url, errors, "B")
        exchange_codes(page_a, page_b)
        check_connected(page_a, "A")
        check_connected(page_b, "B")

        print("2. Speed test (32 MB)")
        run_speed_test(page_a, page_b)
        page_a.screenshot(path=SCREENSHOT_DIR / "lanshare-result.png", full_page=True)

        print("3. Common mistakes give clear messages")
        check_bad_codes(context, url, errors)
        check_wrong_half(context, url, errors)

        browser.close()

    if errors:
        print("\nFAILED: the page raised errors:")
        for error in errors:
            print(f"  {error}")
        return 1
    print("\nAll end-to-end checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
