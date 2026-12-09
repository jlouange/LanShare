# LANShare

Share files, text and documents between devices on the same Wi-Fi, **encrypted end to end**, without uploading anything to a server.

> **Status: step 1 of the plan, the connection test.** Before building the full app, this page answers the one question everything depends on:
> *can two devices on your network connect directly, and how fast?*

## Run the connection test on your Wi-Fi (about 3 minutes)

You need two devices (two laptops, or a laptop and a phone) on the **same Wi-Fi**.

1. Put the page online (see [Deploy to Vercel](#deploy-to-vercel)) or serve it from your laptop:
   ```bash
   python3 -m http.server 8000 --directory web
   ```
   Then open `http://YOUR-LAPTOP-IP:8000` on both devices. Find your IP with `hostname -I`.
2. On **Device A** press **Start**. On **Device B** press **Join**.
3. Copy the code from A to B (any chat app works), then copy B's reply code back to A.
4. Press **Connect**. Both screens show the result.

### Reading the result

| You see | It means | What to do |
|---|---|---|
| ✅ *Direct connection on your local network* | Your Wi-Fi allows device-to-device traffic. | Great: LANShare will work here, and fast. |
| ⚠️ *Not purely on the local network* | It connected via your router's public address. | Works, but slower. Tell us your network type. |
| ❌ *The two devices could not connect* | Most likely **client isolation** on the Wi-Fi. | Try a phone hotspot. If that works, the Wi-Fi is the cause (common on campus, office and guest networks). |

Press **Copy report** and send it to us. It contains the route, latency and speed.

## Deploy to Vercel

The page is plain static files, so there is nothing to build.

1. Push this repository to GitHub.
2. On vercel.com choose **Add New → Project** and import the repository.
3. Set **Root Directory** to `web`. Leave the build command empty.
4. Deploy. Open the Vercel link on both devices.

(Vercel's free plan is for personal, non-commercial projects.)

## How it works

```
Device A                                  Device B
   | -- code 1 (copied by a person) ---->  |
   | <-- code 2 (copied by a person) ----  |
   |                                       |
   |======= direct encrypted channel ======|   (WebRTC: files never touch a server)
```

The codes carry only the connection details the two browsers need to find each other. After that, everything travels directly between the devices and is encrypted by WebRTC (DTLS).

In the full app a small signaling server will replace the copy-and-paste step, so devices can find each other automatically.

## Project layout

```
web/                    the website (deploy this folder)
  index.html            the page
  css/style.css         styles (light and dark)
  js/
    main.js             page logic: connects the page to the modules below
    pairing-code.js     connection details <-> short copyable code
    peer.js             one WebRTC connection (make code, accept code, send)
    speed-test.js       latency and throughput measurement
    diagnostics.js      numbers -> plain-language advice (pure functions)
    ui.js               tiny helpers for the page
tests/
  unit/                 fast tests, no browser:      npm test
  e2e/two_browsers.py   two real browsers connecting: python3 tests/e2e/two_browsers.py
CONTRIBUTING.md         how we write code here
```

## Tests

```bash
npm test                                  # 20 unit tests (needs Node 22+; no packages to install)

pip install playwright                    # once
python3 tests/e2e/two_browsers.py         # two browsers connect, run a speed test, hit common mistakes
```

The end-to-end test runs both pages on one computer. It proves the code works, but only the real two-device test on your Wi-Fi can tell you whether the **network** allows it.

## Roadmap

1. ✅ Connection test (this)
2. Send files and text between devices, with a signaling server and rooms
3. QR codes, accept/decline, device names
4. Scan to PDF, merge, split, images to PDF (in the browser, private)
5. Self-hosted offline mode (one Docker container)
