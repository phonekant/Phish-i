# Phish-i
## Load the extension for testing

In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and select the repository root.
You do not need `npm ci`. The classifier runtime is in `classifier/releases/tiny-hashed-links-v1/vendor/`.

## Make the Chrome Web Store zip

```bash
python3 scripts/package_extension.py
```

The script writes `dist/phish-i-<version>.zip`.
It packs only the committed files that the extension loads (an allow-list in the script).
The PyTorch checkpoint (`.pt`), the browser check and the dataset scripts stay in git but are not in the zip.
The zip has no `key` in `manifest.json`, because the store gives the item its own ID.
The Google OAuth client must then also allow that store ID.

## Checks before committing

```bash
node scripts/check-imports.mjs
```

```bash
node --test tests/*.test.mjs
```

```bash
node scripts/smoke-sw.mjs
```

```bash
node scripts/e2e-open-email.cjs
```

`check-imports` fails if a file the extension loads is missing or left out of the store zip.
`smoke-sw` loads the service worker (Gmail, website and tracker modules) with a mocked `chrome` API.
`e2e-open-email` loads the extension in Chromium on a mock Gmail page and checks that the score and the "Possible phishing" banner follow the open email (it needs Playwright).
`DEV_SCORE_OVERRIDE` in `src/config.js` must stay `null`: the tests and the packaging script refuse anything else.
