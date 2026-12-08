# Phish-i classifier integration package

This package contains the selected `tiny_hashed_links.pt` checkpoint and its browser export.
The checkpoint SHA-256 is `8beec5f9a091f3e7088127711231fc8ca581e0d6ccf9095a771271682ae58e24`.
The checkpoint is the 7 December 2026 update of `tiny_hashed_links.pt`. It was trained with modern company mail, because the
previous model warned on many real receipts and account emails. `model-card.json` (`training_update`) gives the method and the
results of both models. The warning threshold is the same.
It excludes source emails and other model experiments.

## Files and size

- `tiny_hashed_links.pt`: original PyTorch checkpoint, 20,334,252 bytes.
- `assets/`: browser weights, ONNX graphs, tokenizers and model configuration, 22,187,106 bytes.
- `classifier.mjs`: browser input/output interface.
- `worker.mjs`, `runtime.mjs`, `features.mjs`, `evidence.mjs`: inference and input preparation.
- `model-card.json`: model identity, saved threshold and development results.
- `synthetic-checks.json`, `check.html`, `check.mjs`, `browser-verification.json`: six synthetic export checks and their results.
- `vendor/`: the ONNX Runtime Web and tokenizer files that the browser loads, 15,026,252 bytes. See `vendor/README.md`.
- `checksums.json`: file sizes and SHA-256 values for this package.

The browser needs the assets and runtime files; it does not need the `.pt` checkpoint.
Model file size does not establish runtime memory use.

## Local browser check

From this directory, start a local server:

```bash
python3 -m http.server 8771 --bind 127.0.0.1
```

Open `http://127.0.0.1:8771/check.html` in Chrome.
Run `await window.checkClassifier()` in its developer console.
The result must have `passed: true`.
The check compares browser scores with Python scores from this exact checkpoint.
It checks numerical parity, not detection accuracy.

## Interface for Eddy

Load the model once from an extension document, such as an offscreen document.
HTML parsing needs `DOMParser`, which is unavailable in a service worker.
The loader runs inference in a dedicated worker.
Eddy's Gmail worker now uses `src/classifier/client.js` to create that document and request inference.
The root manifest includes the offscreen permission and the WASM content security policy.
Use the existing root extension; do not install a second extension for this model.

```javascript
import {loadClassifier} from './classifier.mjs';

const classifier = await loadClassifier();
const result = await classifier.classify({
  sender: 'IT <support@example.com>',
  subject: 'Document notice',
  body: 'Please review the attached document.',
  metadata: {
    html: '<a href="https://files.example.com/document">View document</a>',
    urls: ['https://files.example.com/document'],
    attachment_names: ['document.pdf'],
    'Reply-To': 'reply@example.com'
  }
});

console.log(result.probability, result.score, result.warning);
await classifier.dispose();
```

Pass the observed sender, subject and decoded message text.
For Eddy's parsed Gmail object, use `email.text` as `body` and `email.html` as `metadata.html`.
Use the available From header or sender name and address as the sender string.
Map parsed attachment filenames to `metadata.attachment_names`.
Leave unavailable evidence empty.
Do not pass source labels or generated verdicts as message evidence.
Omit `trusted_authentication` until the receiving code establishes which authentication results are trusted.

The returned object contains:

| Field | Meaning |
| --- | --- |
| `probability` | Calibrated model phishing probability from zero to one |
| `score` | Integer `round_even(float32(probability) * 99) + 1`, using float32 multiplication |
| `warning` | `score >= 65` |
| `threshold` | Saved threshold, 65 |
| `modelId` | `tiny-hashed-links-v1` |
| `odds` | Combined log-odds, for numerical checks |
| `ms`, `chunks` | Inference time and contextual chunk count |

Higher scores mean higher phishing risk.
The three underlying classes are `legit`, `spam` and `phishing`.
The interface does not assign Eddy's four visual levels or Maggie's three visual states.
The Gmail worker passes `probability` into Eddy's existing `classifierProb` input.
The popup shows the model score and the rules-only score separately from the combined heading.
If inference fails, the worker uses the existing rules and the popup displays a notice.
The combined score has not inherited this model's evaluation results.

The runtime files are in `vendor/`, so the extension works without `npm ci`.
The root manifest allows the local WASM runtime through its content security policy.
Do not load executable runtime code from a remote CDN.

## Measurements and limits

The saved development accuracy is 99.11% internally, 84.06% on FERB and 88.10% on Diagnostic.
FERB phishing recall is 73.41%; its false-warning rate is 5.43%.
These datasets have been reused during development.
They do not establish independent real-inbox accuracy or a deployment guarantee.

All six synthetic checks passed in local Chrome with exact score agreement.
The maximum absolute log-odds difference was below 0.00001.
The unpacked extension passed six parity checks in temporary Chromium.
A simulated Gmail API response also passed through Eddy's analysis handler and popup.
A simulated model failure returned the rules-only result and displayed its notice.
These checks used synthetic messages; no real Gmail account was accessed.
Live Gmail sign-in and message testing remain required.
Long-message latency and runtime memory still require extension testing.

The model includes pretrained components and learned weights from the project's research datasets.
Keep the source and license records in `classifier/data/README.md` with the project.

## Test the existing extension

In Chrome, load the repository root through the extensions page.
Connect Gmail through Eddy's existing popup and open an email.
Expand its result to compare the model, rules-only and combined scores.
The model threshold remains 65; Eddy's combined score retains his existing levels.

## Popup risk levels

`levels.json` gives the score where each popup level starts.
The model and its warning threshold do not change.

| Level | Scores | Why this start | Test: phishing caught | Test: false warnings |
|---|---|---|---|---|
| Low risk | 1–29 | – | – | – |
| Be careful | 30–64 | chosen by the team | 98.1% | 0.31% |
| Danger | 65–100 | saved model threshold | 95.9% | 0.11% |

"Phishing caught" and "false warnings" count the emails at that level or higher.
On the calibration split, 30 caught 98.7% of phishing with 0.56% false warnings.
The calibration and test splits are reused development data, not real inboxes.
Real false-warning rates can be higher. On FERB, the threshold of 65 gave 259 false warnings in 4,772 legitimate emails.
