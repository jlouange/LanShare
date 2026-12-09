# How we write code here

The goal is code that a new contributor can read once and change safely. We use the **Zen of Python** (run `python3 -c "import this"`) as our guide. It is written for Python, but its ideas apply to any language. Here is what each one means in this project.

| Principle | What it means here |
|---|---|
| **Beautiful is better than ugly** | Consistent formatting, clear names. `megabytesPerSecond`, not `mbps2`. |
| **Explicit is better than implicit** | No magic. Numbers get names (`HIGH_WATER_BYTES`), messages are listed in one `Message` table, and `$()` fails loudly when an element is missing. |
| **Simple is better than complex** | No framework and no build step. Plain files that a browser can run. Add a dependency only when it removes more code than it adds. |
| **Complex is better than complicated** | WebRTC is complex. `peer.js` hides that complexity behind four methods, so the rest of the app stays simple. |
| **Flat is better than nested** | Prefer early `return`s and small functions over deep `if` nesting. |
| **Sparse is better than dense** | One idea per line. Blank lines between steps. |
| **Readability counts** | Every file starts with a comment saying what it is for and why it exists. Comments explain *why*, not *what*. |
| **Special cases aren't special enough to break the rules** | Browser quirks (Firefox vs Chrome) live in one function with a comment, not scattered around. |
| **Errors should never pass silently** | Catch only to explain or recover, and say why in a comment. Show users a clear message, and keep the original error for developers (`cause`, `console.error`). |
| **In the face of ambiguity, refuse the temptation to guess** | A bad code gives a precise message ("That is a reply code…"), not a guess. |
| **There should be one obvious way to do it** | One place for each job: advice rules in `diagnostics.js`, page helpers in `ui.js`. |
| **If the implementation is hard to explain, it's a bad idea** | If you cannot describe a function in one sentence, split it. |
| **Now is better than never. Although never is often better than *right* now** | Ship small, tested steps. Do not rush half-built features. |

## Concrete rules

- **One job per module.** `main.js` only wires the page to the modules; it contains no network logic.
- **Pure functions where possible.** Anything that turns input into output without touching the page or the network (`diagnostics.js`, `pairing-code.js`) must have unit tests.
- **No global state.** `main.js` keeps its state in one `state` object; modules use classes with private fields (`#like-this`).
- **Document public functions** with a short JSDoc comment: what it does, what it takes, what it returns, what it throws.
- **Name things for what they mean**, and give every threshold or timeout a named constant with its unit (`_MS`, `_BYTES`).
- **User-facing text is plain language.** No jargon without explanation, and always say what to do next.
- **Python code** (tests, and the future signaling server) follows PEP 8, uses type hints, and keeps functions short.

## Before you open a pull request

```bash
npm test
python3 tests/e2e/two_browsers.py
```

Add a test for the behaviour you changed. If you fixed a bug, write the test that would have caught it first.
