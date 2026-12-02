# Phish-i

A Chrome (Manifest V3) extension that warns about phishing emails, lookalike websites and
third-party trackers. COMP 334, Wesleyan.

| Part | Owner | Folder |
| --- | --- | --- |
| Gmail sign-in, Gmail API retrieval, email analysis | Eddy | `src/` |
| Email phishing classifier (primary email verdict) | Phone | `classifier/releases/tiny-hashed-links-v1/`, `src/classifier/` |
| Website impersonation check | Caroline | `domains/` |
| Tracker detection and blocking | David | `trackers/` |
| Popup and banner design | Maggie | `extension/ui/` |

## Setup

The demo loads the **repository root** as one extension. `trackers/manifest.json` is David's
standalone test configuration; don't load it at the same time as the root.

1. Install the classifier's browser runtime (onnxruntime-web and the tokenizer). It is not
   committed, and without it the email model is unavailable:

   ```bash
   cd classifier/releases/tiny-hashed-links-v1 && npm ci
   ```

2. Check that every file the extension loads exists (run from the repo root):

   ```bash
   node scripts/check-imports.mjs
   ```

3. In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and
   choose the repository root.

## Tests

```bash
node --test tests/*.test.mjs
```

```bash
node scripts/smoke-sw.mjs
```

The first runs the email verdict tests. The second loads the real service worker under a
stubbed `chrome` API and checks listener registration, message routing, storage keys and email
analysis with the model available and unavailable.

## How the email verdict works

Phone's classifier scores the whole email (sender, subject, body, plus link, Reply-To and
attachment evidence) and returns a 1–100 score. It warns when `score >= 65`, its saved
threshold. The popup shows that score and warning; it is a model score, not a probability.
Eddy's rule-based score (`src/scoring/score.js`) is shown separately for comparison and is never
combined with the model. If the model can't run, the popup says so instead of showing a verdict.
