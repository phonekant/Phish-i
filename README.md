<p align="center"><img src="src/icons/fish-happy.svg" alt="Phish-i logo: a smiling blue fish" width="96"></p>

<h1 align="center">Phish-i</h1>

<p align="center">
Phish-i is a Chrome extension that warns you when an email in Gmail looks like phishing or a website pretends to be one you know.<br>
It also blocks hidden trackers on the websites you visit.<br>
It is for anyone who reads Gmail on a computer. The email check runs in your browser, so your email is not sent to an AI service.
</p>

<p align="center"><img src="docs/images/demo.gif" alt="Animated demo: an email from a fake bank opens in a test inbox, a red 'Possible phishing' banner appears above it, then the Phish-i popup shows a score of 99 out of 100 and lists the warning signs it found" width="820"></p>

> [!NOTE]
> All screenshots and the demo come from the running extension on the project's test pages. Every email, name, address and website in them is fictional, and the domains use the reserved `.example` and `.test` names.

**Contents:** [Why it matters](#why-it-matters) · [What Phish-i does](#what-phish-i-does) · [Quick start](#quick-start) · [Using Phish-i](#using-phish-i) · [How it works](#how-it-works) · [Engineering decisions](#engineering-decisions) · [Privacy and permissions](#privacy-and-permissions) · [Datasets](#datasets) · [Testing](#testing) · [Results](#results) · [Limitations](#limitations) · [Project layout and development](#project-layout-and-development) · [Team](#team) · [Licences and credits](#licences-and-credits)

## Why it matters

- **Phishing is the most-reported online crime.** About 1 in 5 cybercrime complaints to the FBI in 2025 was phishing, more than any other type (191,561 of 1,008,597 complaints). People reported losing $20.9 billion to online crime that year. ([FBI IC3 2025 Internet Crime Report](https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf))
- **New phishing attacks appear all the time.** Around 9,300 new phishing attacks were spotted every day at the end of 2025 (853,244 from October to December). ([APWG Phishing Activity Trends Report, Q4 2025](https://docs.apwg.org/reports/apwg_trends_report_q4_2025.pdf), pp. 3–4)
- **Older people are hit most often.** Phishing was the scam that people over 60 reported most (more than 48,000 complaints), which is why Phish-i explains every warning in plain language. ([FBI IC3 2025 Internet Crime Report](https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf))

## What Phish-i does

| | |
|---|---|
| **Checks the email you open** | When you open an email in Gmail, Phish-i gives it a risk score from 1 to 100 and shows it on the toolbar fish and in the popup. "See why" lists what it noticed and what to do. |
| **Warns inside Gmail** | If the score is 65 or more, a "Possible phishing" banner appears above the email, before you click anything. |
| **Checks websites** | Before a page loads, Phish-i checks whether its address imitates a well-known website or is on a list of reported phishing sites. A likely fake is replaced by a block page. A milder match shows a short warning on the page. |
| **Blocks trackers** | Requests to known advertising, analytics, fingerprinting, social and cryptomining trackers are blocked, and the popup lists the ones it found on the current page. |
| **Explains the tricks** | Most warning signs link to a short page that explains the trick behind them, such as hidden links or forged senders. |

## Quick start

You need desktop Chrome 116 or newer and a Gmail account. There is no build step.

1. Download the code: `git clone https://github.com/phonekant/Phish-i.git` (or **Code → Download ZIP** on GitHub, then unzip it).
2. In Chrome, open `chrome://extensions`, turn on **Developer mode** (top right) and click **Load unpacked**. Select the `Phish-i` folder, the one that contains `manifest.json`.
3. Click the puzzle-piece icon in the toolbar and pin **Phish-i**, so the fish stays visible.
4. Open [Gmail](https://mail.google.com), click the fish and choose **Sign in with Google**. Phish-i asks for read-only access to Gmail.
5. Open any email. The fish shows its score, and the popup shows the result.

The website check and tracker blocking work straight away and do not need the Gmail sign-in.

> [!IMPORTANT]
> **Gmail sign-in works only for accounts we have added as testers.** Phish-i's Google sign-in is still in Google's "testing" mode, so Google allows only the accounts on our tester list. To be added, send the Google account you want to use to one of the [team](#team) privately (please don't post it in a public issue). The website check and tracker blocking work without signing in.

<details>
<summary><b>Details: extension ID, settings and the store build</b></summary>

- **Extension ID.** `manifest.json` contains a `key`, so every unpacked copy gets the same extension ID, `migiahkinpphdceegfegklojckhhkklb`. The Google OAuth client is set up for that ID; with a different ID, sign-in fails.
- **No `npm ci`.** The model's runtime (ONNX Runtime Web and the tokenizer library) is already in [`classifier/releases/tiny-hashed-links-v1/vendor/`](classifier/releases/tiny-hashed-links-v1/vendor/README.md).
- **Settings.** The popup has one main switch, "Protection is on", and a switch for each part: phishing email check, fake website check and tracker blocking. They are saved in Chrome and stay after a restart. "Disconnect Gmail" signs out.
- **First website check.** The first time a website is checked, Phish-i downloads the list of popular websites it compares against. Later checks use the saved copy.
- **Store build.** `python3 scripts/package_extension.py` writes the Chrome Web Store zip; see [Project layout and development](#project-layout-and-development).

</details>

## Using Phish-i

### The email score

Each email gets a score from 1 to 100 and one of three levels. The level is always written out in words and shown by the fish, so it does not depend on colour.

| Low risk (1–29) | Be careful (30–64) | Danger (65–100) |
|:---:|:---:|:---:|
| <img src="docs/images/popup-low.png" alt="Popup for an email from a known sender: green check, 'No warning signs found', score 1 out of 100, Low risk, and a calm fish" width="250"> | <img src="docs/images/popup-careful.png" alt="Popup for an invoice from an unknown free-mail address: amber exclamation mark, 'Be careful with this email', score 36 out of 100, Be careful, and a wary fish looking at a hooked envelope" width="250"> | <img src="docs/images/popup-danger.png" alt="Popup for a fake bank email: red warning triangle, 'This email looks like phishing', score 99 out of 100, Danger, and an alarmed fish next to a hooked envelope" width="250"> |
| A note from a known sender | An invoice from a stranger, asking for payment | A fake bank asking you to log in |

The toolbar fish changes in the same way (calm, wary or alarmed) and shows the score. A low score is not a promise: the popup adds "Phish-i can miss some phishing. If the email asks for something unusual, check with the sender another way." From 65, a banner also appears in Gmail. [Results](#results) shows how often each level is right on the test data.

### "See why"

"See why" in the popup gives the model's score and up to three signs that Phish-i noticed, each with the evidence from the email, why it matters and what to do. This is the actual text for the fake bank email in the screenshots:

<table><tr><td width="290"><img src="docs/images/popup-danger-why.png" alt="The popup with 'See why' open for the fake bank email, listing three warning signs with explanations and links to the Learn pages" width="270"></td><td>

> Model score: 99 out of 100. The Phish-i model compares the whole email with phishing and normal emails it learned from.
>
> **What Phish-i noticed**
>
> **The sender's domain says it did not send this email.**
> That is a strong sign the From address is forged.
> **Do not trust the From address. Contact the company through its website or app.**
> *How the sender check works →*
>
> **A link shows one website but goes to another.**
> A link shows "www.northwind.example" but actually goes to northwind-secure-login.test.
> It hides where you would really land.
> **Do not click its links. Type the website address into the address bar yourself.**
> *How hidden links work →*
>
> **Replies would go to a different address from the sender's.**
> If you hit reply, your message goes to help@other-mailbox.test, not alerts@northwind-secure-login.test.
> Scammers can show a trusted sender and still get your answer.
> **Do not reply. Write to the person at an address you already know.**
> *How fake sender names work →*

</td></tr></table>

The links at the end of each sign open Phish-i's Learn page, which explains that trick with examples.

When Gmail confirms that an email really comes from a company's domain, and nothing suggests a fake sender, link or attachment, Phish-i may show a lower score than the model gave. "See why" then says so and shows both numbers ([why](#engineering-decisions)).

If the email model cannot run, Phish-i scores the email with its rules only. The popup says "The email model didn't run — this is a rules-only check.", the fish shows "!", the result is at most "Be careful", and no banner appears.

### The Gmail banner

<img src="docs/images/gmail-banner.png" alt="A test inbox showing the fake bank email with a red 'Possible phishing' banner above it: the model scored it 99 out of 100, two warning signs, the advice 'Do not enter your password from a link in this email. Go to the site yourself.', and a Dismiss button" width="820">

The banner appears above an email whose model score is 65 or more. It shows the score, the two strongest signs and one next step. **Dismiss** hides it for that email until you reload Gmail.

### Websites

When a website's address looks like a well-known site but is not it, Phish-i acts on how strong the match is.

| Likely fake: the page is blocked | Weaker match: a short warning |
|:---:|:---:|
| <img src="docs/images/block-page.png" alt="Block page titled 'This website is not northwind.example', website risk score 75 out of 100, showing the real address and this page's address with the changed character marked: o is changed to 0. Buttons: 'Take me back to safety', 'Go to the real northwind.example', and a 'Continue to this website anyway' link" width="400"> | <img src="docs/images/website-warning.png" alt="A test web page with a Phish-i card in the top right corner: 'Be careful with this website', northwind.account-help.test looks like northwind.example but is a different website, website risk score 60 out of 100" width="400"> |

- **Block page.** Shown instead of the page when the address imitates one of the 10,000 most visited websites closely enough to score 65 or more, or when the site is on a reported-phishing list. It shows the real address next to this one, with the difference marked. **Take me back to safety** returns to the page before the fake one, and **Go to the real …** opens the real site. **Continue to this website anyway** asks you to confirm, then opens the page and does not block that site again until Chrome closes.
- **Warning card.** For a weaker match, a card appears in the corner of the page for 6 seconds. The page still works.
- **Popup and fish.** On any website, the popup shows the check's result and score. The toolbar fish also shows the score when it is 65 or lower.

### Trackers

<img src="docs/images/popup-trackers.png" alt="The tracker part of the Phish-i popup on a test news page: Trackers blocked 3, then the trackers on this page: Google, advertising, googlesyndication.com; Google, analytics, google-analytics.com; Meta, fingerprinting, facebook.net; each with a one-line explanation" width="300" align="right">

Tracker blocking is on by default. The popup shows how many different trackers were blocked in your open tabs, and **Trackers on this page** lists each one with the company, its category and a one-line explanation of what it does. Turning off **Block trackers** stops the blocking.

The example on the right is a test page that loads three known trackers.

<br clear="right">

## How it works

Phish-i is one Chrome extension built on Manifest V3, Chrome's current extension format. A single background script (the service worker) runs out of sight and loads three modules. Each module saves its result per browser tab, and every screen reads that saved result, so the popup, the toolbar fish, the Gmail banner and the website pages agree with each other.

```mermaid
flowchart TB
  subgraph SW["One background service worker"]
    direction LR
    G["Gmail module"]
    W["Website check"]
    T["Tracker module"]
  end
  S[("Per-tab results<br/>(session storage)")]
  subgraph UI["What you see"]
    direction LR
    P["Popup and<br/>toolbar fish"]
    B["Gmail banner"]
    X["Block page and<br/>website warning"]
  end
  M["Local email model<br/>(offscreen document)"]
  R["Tracker block rules<br/>(Chrome's network engine)"]
  API["Gmail API<br/>(read-only)"]
  L["Tranco and<br/>Phishing Army lists"]

  G & W & T --> S --> P & B & X
  G <-- "score" --> M
  G -- "fetch the open email" --> API
  W -- "download daily or 4-hourly" --> L
  T -- "turns on and off" --> R
```

### An email's path

```mermaid
flowchart LR
  A["You open an email<br/>in Gmail"] --> B["Fetch it<br/>(Gmail API, read-only)"]
  B --> C["Parse headers, sender checks,<br/>links, attachments, text"]
  C --> D["Local model<br/>score 1–100"]
  C --> E["Rules<br/>warning signs"]
  D --> F["Verified-sender limit"]
  E --> F
  F --> G["Level<br/>1–29 / 30–64 / 65–100"]
  G --> H["Toolbar fish<br/>and popup"]
  G -- "65 or more" --> I["Gmail banner"]
```

1. A small script that runs inside the Gmail page (a content script) reports which email is open. The service worker fetches that one message through the Gmail API with a read-only token.
2. The message is parsed into its sender, Gmail's sender checks, links, attachment names and text. The sender checks (SPF, DKIM and DMARC) are records with which a domain says which servers may send its mail and signs it; Gmail reports whether each passed ([`src/gmail/parse.js`](src/gmail/parse.js)).
3. The email model scores it. It is several small AI models working together (BERT Tiny plus three simpler text models). They read the sender, subject, body and links and give a score from 1 to 100. They were trained on public collections of real and AI-written phishing, spam and normal email ([Datasets](#datasets)). The models run in a hidden extension page (an offscreen document) using ONNX Runtime Web, a library that runs AI models inside the browser, so the email text never leaves your computer ([model card](classifier/releases/tiny-hashed-links-v1/model-card.json)).
4. Rules look for 27 warning signs, such as a failed sender check, a link that shows one address and goes to another, or a request for a password ([`src/scoring/score.js`](src/scoring/score.js)). They explain the score, and they give the score when the model cannot run.
5. If Gmail's DMARC check confirms that the email really comes from the domain in its From address, and nothing suggests a fake, the shown score is capped at 29 or 64 ([`src/scoring/sender.js`](src/scoring/sender.js)).
6. The score sets the level, the toolbar fish, the popup and, from 65, the banner.

### A website's path

```mermaid
flowchart LR
  A["You open a website"] --> B{"On the reported-<br/>phishing list?"}
  B -- yes --> K["Block page"]
  B -- no --> C["Compare the address with<br/>popular websites (Tranco)"]
  C --> D["Website risk score"]
  D -- "65+ and copies a<br/>top-10,000 site" --> K
  D -- "29 to 65" --> Y["Warning card on the page"]
  D --> N["Score in the popup<br/>and on the fish"]
```

The check starts before the page loads, so a fake page can be stopped early. The address is compared with the [Tranco list](https://tranco-list.eu/) of popular websites for five kinds of imitation: lookalike letters from other alphabets, the digit 0 for the letter o, small spelling changes, a brand name with extra words (`northwind-login.example`), and a brand's address placed in front of another domain (`northwind.example.account-help.test`). The detector's small built-in list of known phishing domains and the [Phishing Army](https://phishing.army/) list of reported phishing sites catch pages whose names do not look like any brand. The detector and its tests are in [`domains/`](domains/tests/README.md).

### Trackers

Blocking happens inside Chrome's network engine through a declarative rule set built from the [Disconnect.me Tracker Protection list](https://disconnect.me/lists/basicfilter) (licensed CC BY-NC-SA 4.0; see [Licences and credits](#licences-and-credits)). One more rule removes common tracking parameters (`utm_*`, `fbclid`, `gclid`, `msclkid`, `mc_cid`, `mc_eid`) from page addresses. To list what was blocked, the tracker module watches requests and looks up each domain's company and category. The module's own documentation is in [`trackers/readme.md`](trackers/readme.md).

## Engineering decisions

Each decision below gives the problem, what Phish-i does about it, and what that costs. The figures come from the comments in the linked files.

**1. Run the email model inside the browser**
- *Problem:* checking an email with an online AI service would mean sending the email out of your computer.
- *Solution:* the model is exported to ONNX and runs with ONNX Runtime Web in an offscreen document, because Chrome's service worker cannot run it. Model runs are queued one at a time, so a burst of opened emails cannot start an unlimited number of them ([`src/classifier/offscreen.js`](src/classifier/offscreen.js)).
- *Trade-off:* the extension carries about 37 MB for this (22,187,101 bytes of model files and 15,039,805 bytes of runtime), the model has to be small, and the security policy has to allow WebAssembly (`wasm-unsafe-eval`).

**2. A model for the score, rules for the explanation**
- *Problem:* a model gives a number but cannot say why, and it can fail to load.
- *Solution:* 27 hand-written warning signs run next to the model. They fill "See why", and they score the email when the model cannot run ([`src/scoring/score.js`](src/scoring/score.js)).
- *Trade-off:* the rules' weights are the team's judgement, not fitted to data. So a rules-only result shows "!" instead of a number and never goes above "Be careful" ([`src/gmail/badge.js`](src/gmail/badge.js)).

**3. Trust what Gmail can prove about the sender**
- *Problem:* the model was too sure about normal company mail. In the team's own checks a Microsoft sign-in alert scored 99, a PayPal receipt 99, a Chase fraud alert 87 and a Coinbase price alert 71.
- *Solution:* when Gmail's DMARC check confirms the sender's domain, the shown score is capped: at 29 for a sender you have had mail from or a well-known company, and at 64 for other domains, because anyone can buy a domain and pass the check for it. There is no cap for free email addresses, for invoices, shared files and signature requests (scammers send these through real PayPal, DocuSign, Google and Dropbox accounts), or when any sign points to a fake sender, link or attachment ([`src/scoring/sender.js`](src/scoring/sender.js)).
- *Trade-off:* if the account of someone you know is hacked, its email still passes the check and shows "Low risk".

**4. Block only copies of very popular websites**
- *Problem:* little-known websites often look like other little-known websites. Blocking every close match blocked 144 of 1,000 real websites ranked between 900,000 and 1,000,000 in Tranco.
- *Solution:* a page is blocked only when a single match scores 65 or more and the site it copies is in the top 10,000, with a brand name of at least 3 letters. That blocked 10 of the same 1,000 sites. The top 1,000 would have left out banks such as chase.com (rank 4,601), and a 4-letter minimum would have left out ups.com, dhl.com and irs.gov ([`src/block/guard.js`](src/block/guard.js)).
- *Trade-off:* copies of smaller websites get at most a warning card, and 10 in 1,000 obscure real sites can still be blocked.

**5. Add a reported-phishing list**
- *Problem:* most phishing pages now sit on free hosting (`pages.dev`, `vercel.app`, `blogspot.com`) under names that look like no brand. On 285 live phishing hosts reported to OpenPhish, the lookalike check blocked 14.
- *Solution:* the Phishing Army list, which held 266 of those 285, is downloaded by each browser and kept for 4 hours. Hosts in the Tranco top 100,000 are never blocked by it, because the list also contains real services that some scammers use, such as `dub.sh` ([`src/block/phishing-list.js`](src/block/phishing-list.js)).
- *Trade-off:* a new phishing page is caught only once someone has reported it, and its terms allow personal use only.

**6. Block trackers with Chrome's built-in rules**
- *Problem:* a tracker request has to be stopped before it leaves the browser, on every page you visit.
- *Solution:* the Disconnect list is turned into a fixed rule set that Chrome's network engine applies by itself, without waiting for the extension's code ([`trackers/readme.md`](trackers/readme.md)). The extension only watches requests afterwards to list them in the popup.
- *Trade-off:* the rules ship inside the extension, so a newer tracker list needs a new build ([`trackers/scripts/build_tracker_rules.py`](trackers/scripts/build_tracker_rules.py)), and tracking done by the website itself is not blocked.

**7. One background worker, one place that decides the icon**
- *Problem:* three modules written by three people all want to show something, and the popup, fish and banner must never disagree.
- *Solution:* the three modules load in one service worker and save their results per tab; a single file decides what the toolbar fish shows, so trackers never put a number on it ([`src/gmail/badge.js`](src/gmail/badge.js)).
- *Trade-off:* one missing file stops the whole worker, with no visible error. The file check and the service-worker smoke test in [Testing](#testing) exist for that reason.

## Privacy and permissions

**What stays on your computer.** The email model, the warning-sign rules, the website comparison and the tracker matching all run inside Chrome. Phish-i has no server of its own, and it never sends your email, the websites you visit or the trackers it finds to anyone.

**The only network requests Phish-i makes:**

| To | When | What is sent or received |
|---|---|---|
| Google sign-in (through Chrome) | When you click "Sign in with Google" | Chrome handles the sign-in and gives Phish-i a read-only token |
| `gmail.googleapis.com` | When you open an email | Phish-i asks Gmail for that one message, and for up to 5 earlier messages from the same sender, to see whether you have heard from them before |
| `tranco-list.eu` | At most once a day | Downloads the list of popular websites; nothing about you is sent |
| `phishing.army` | At most every 4 hours | Downloads the list of reported phishing sites; nothing about you is sent |

The tracker list is built into the extension, so it needs no download.

**What is saved, and for how long:**

| Where | What | How long |
|---|---|---|
| Chrome's session storage | For each tab: the open email's sender, subject, score and warning signs (a sign can quote a link or reply address); the website check result; the tracker domains found. Also the last 10 email results (subject cut to 80 characters) and the sites you chose to open anyway | Until Chrome closes; a tab's entries are removed when the tab closes |
| Chrome's local storage | Your settings, whether you are signed in, and a copy of the reported-phishing list | Until you remove the extension |
| The extension's IndexedDB | The popular-websites list | Replaced after 24 hours |

Email bodies are never saved. The service-worker log never contains an email's body, subject or the sign-in token; a test checks this ([Testing](#testing)). Email text is always placed on screen as plain text, never as HTML, so an email cannot inject code into the popup or the banner.

**Permissions** (from [`manifest.json`](manifest.json)):

| Permission | Why Phish-i needs it |
|---|---|
| `identity` | To get the Google sign-in token for the Gmail API |
| `storage` | To save settings and each tab's results |
| `webNavigation` | To start the website check when you open a page, before it loads |
| `offscreen` | To run the email model in a hidden extension page, because the service worker cannot run it |
| `tabs` | To match results to the page in each tab, and to show the block page |
| `webRequest` | To see which tracker requests a page made, so the popup can list them |
| `declarativeNetRequest` | To block tracker requests and remove tracking parameters inside Chrome |
| `https://mail.google.com/*` | To find the open email and show the banner |
| `https://gmail.googleapis.com/*` | To read the open email (read-only scope `gmail.readonly`) |
| `https://tranco-list.eu/*`, `https://phishing.army/*` | To download the two website lists |
| `<all_urls>` | To check every website, show the warning card on it, and block trackers on it |

The content security policy allows `wasm-unsafe-eval` because the model runs as WebAssembly. All of the model's code is in the extension; nothing is loaded from the internet.

## Datasets

The email model learned from public collections of real and AI-written phishing, spam and normal email, and was tested on the sets in [Results](#results). The website check and tracker blocking use public lists. Full sources, sizes and licences are in **[docs/DATASETS.md](docs/DATASETS.md)**.

| Used for | Data | Size | Licence |
|---|---|---|---|
| Training the email model | Phishing Email Curated Datasets (Champa et al.), the Nazario phishing corpus, phishing_pot, PhishFuzzer, and AI-generated phishing emails (Eze and Shamir) | 241,479 emails | CC BY 4.0 and CC BY-NC 4.0; one source states none |
| Retraining on modern mail | Really Good Emails gallery and Apache announcements | 6,307 emails | Not stated in the repository |
| Testing the email model | Held-out `test` set and modern company mail, plus the additional evaluation sets FERB, Diagnostic, `campus_test` and `finance_test` | 84 to 13,618 emails each | See [DATASETS.md](docs/DATASETS.md#email-model-test-sets) |
| Separate benchmark | Phishing Validation Emails v3 | 2,000 emails | CC BY 4.0 |
| Website check | Tranco top sites, Phishing Army list, a small built-in list of known phishing domains, Public Suffix List | Live lists | See [DATASETS.md](docs/DATASETS.md#website-check-lists) |
| Tracker blocking | Disconnect.me Tracker Protection list | 3,603 domains | CC BY-NC-SA 4.0 |

## Testing

Phish-i is tested in layers, from single functions up to the whole extension in a real browser. Each layer catches a kind of problem that the others cannot. None of the automatic tests uses a real Gmail account or the internet: the emails and addresses are made up, and the Gmail API, the sign-in and the website lists are replaced with fixed test data.

| Layer | What it checks | How | Why this layer exists |
|---|---|---|---|
| **File check**<br>`node scripts/check-imports.mjs` | Every file the extension loads exists and is included in the Chrome Web Store zip | Follows every import from the manifest | One missing file stops the whole service worker from starting, with no visible error |
| **Unit tests**<br>`node --test tests/*.test.mjs` | Score levels, the verified-sender cap, the "See why" advice, how the open email is tracked, the toolbar badge, which websites get blocked, the phishing list and the settings flags | Node's test runner with a fake `chrome` API ([`tests/chrome-mock.mjs`](tests/chrome-mock.mjs)) | Fast, exact checks of each decision, including edge cases such as scores of exactly 29, 30, 64 and 65 |
| **Website detector tests**<br>`node --test domains/tests/*.test.js` | Hundreds of addresses that must or must not be flagged: lookalike letters, spelling changes, brand names with extra words, the built-in known phishing domains and real sites | A fixed list of popular sites instead of the live Tranco list | The detector must catch fakes without warning on real sites; these cases pin both down |
| **Service-worker smoke test**<br>`node scripts/smoke-sw.mjs` | The real service worker with all three modules: each message has one owner, results do not overwrite each other, an outage of the website list does not break the email check, "Protection off" stops everything, and logs never contain an email body, subject or token | Loads `src/background.js` with the fake `chrome` API and a made-up Gmail message | The three modules were written by different people and share one worker; this is where they meet |
| **Browser test**<br>`node scripts/e2e-open-email.cjs` | In Chromium with the extension loaded: the score follows the open email even when you switch emails quickly, the banner, popup and fish agree, rules-only mode, the website check, and failures | Playwright opens a mock Gmail page. The sign-in, the Gmail API and the model's reply are faked; slow replies are held back on purpose to force the timing problems real users could hit | Timing problems and disagreements between screens appear only in a real browser |
| **Model checks** | The browser version of the model gives the same score as the original Python model, and how well the model catches phishing | Six made-up emails compared in Chrome ([`check.html`](classifier/releases/tiny-hashed-links-v1/README.md#local-browser-check)); test sets from [DATASETS.md](docs/DATASETS.md#email-model-test-sets) | Exporting a model to the browser can change its numbers without any error |

`scripts/e2e-open-email.cjs` needs Playwright with Chromium (`npm i -D playwright`, then `npx playwright install chromium`). The other commands need only Node.js.

## Results

### Automatic tests

Run on commit `caf97a7` (the `main` branch on 8 December 2026).

| Command | Result | What this means |
|---|---|---|
| `node scripts/check-imports.mjs` | Passed | Every file the extension needs is present and packaged |
| `node --test tests/*.test.mjs` | 72 of 72 passed | Each scoring and display decision works as written |
| `node --test domains/tests/*.test.js` | 509 of 509 passed | The website detector flags and ignores every address it is expected to |
| `node scripts/smoke-sw.mjs` | 33 of 33 passed | The three modules run together in one worker without getting in each other's way |
| `node scripts/e2e-open-email.cjs` | 25 of 32 passed, **7 failed** | The tests have not caught up with three recent changes; see below |

> [!NOTE]
> **Why 7 browser checks fail.** None of them is a crash or a wrong warning shown to a user; each test expects behaviour that the team has since changed on purpose:
> - **4 checks** ("see why no signs", "rules-only (rules score 98)", "model 45", "model 80") use made-up emails that pass Gmail's sender check from a sender you know. The [verified-sender cap](#an-emails-path) now caps those at 29, so the scores the tests expect never appear.
> - **2 checks** ("website lookalike", "known-phishing") expect a lookalike or known phishing page to stay open so the popup can be read. The block page now replaces those pages.
> - **1 check** ("no service-worker, Gmail page or popup errors") counts an error that the test causes on purpose: a "Domain detection failed" message while the test pretends the popular-websites list is offline. It is reported under the popup's name, so the test's filter for that expected error misses it.

### Email model

These numbers come from the [model card](classifier/releases/tiny-hashed-links-v1/model-card.json). "Caught" means the model scored a phishing email 65 or more ("Danger"). A "false warning" means it gave that score to an email that was not phishing. The first two sets are held back from the model's own training data; FERB, Diagnostic, `campus_test` and `finance_test` are additional evaluation sets.

| Test set | Phishing caught | False warnings | What this means |
|---|---|---|---|
| Held-out `test` set | 94.8% (2,489 of 2,626) | 0.09% (10 of 10,992) | Out of 100 phishing emails, it flagged about 95; about 1 in 1,100 other emails was wrongly flagged |
| Modern company mail | (no phishing in this set) | 1.3% (11 of 856) | About 1 in 78 recent receipts, account and company emails was wrongly flagged (before the 7 December retraining: 87 of 856, about 1 in 10) |
| FERB | 66.0% (3,106 of 4,708) | 3.1% (150 of 4,772) | It caught about 2 in 3 phishing emails, and wrongly flagged about 3 in 100 others |
| Diagnostic | 93.5% (935 of 1,000) | 15.8% (158 of 1,000) | It caught most phishing, but wrongly flagged about 1 in 6 normal emails |
| `campus_test` | 80.4% (218 of 271) | (no normal email in this set) | It caught about 4 in 5 of the phishing emails in this set |
| `finance_test` | 92.3% (48 of 52) | 0% (0 of 32) | It caught about 9 in 10 of the phishing emails and wrongly flagged none of the 32 others |

**Takeaway:** on emails like the ones it learned from, the model catches about 95 in 100 phishing emails with very few false warnings. On the additional evaluation sets it does worse: it misses about 1 in 3 phishing emails in FERB, and wrongly flags about 1 in 6 normal emails in Diagnostic.

### Where the levels start

"Be careful" starts at 30 and "Danger" at 65 ([`levels.json`](classifier/releases/tiny-hashed-links-v1/levels.json)). Measured on the held-out test set, counting the emails at that level or higher:

| Level starts at | Phishing caught | False warnings | What this means |
|---|---|---|---|
| 30 (Be careful) | 97.3% | 0.27% | About 97 in 100 phishing emails get at least "Be careful"; about 1 in 370 other emails does too |
| 65 (Danger) | 94.8% | 0.09% | About 95 in 100 phishing emails get "Danger"; about 1 in 1,100 other emails does too |

> [!CAUTION]
> **Read these results with care.**
> - **Not real inboxes.** The model card says these test sets "have been reused during development". They are not an independent measure of accuracy on your own email, and real false-warning rates can be higher.
> - **The model's score, not the shown score.** The numbers measure the model alone. Phish-i then caps the score for verified senders (lower) and falls back to rules when the model cannot run; those changes are not included in these numbers.
> - **Links only.** For FERB and Diagnostic the model saw only the links written in the email text, not hidden links behind the text.
> - **Known false warnings.** While making the screenshots for this README, two ordinary made-up emails scored as "Danger": a campus IT maintenance notice scored 86, and a "your storage is almost full" notice scored 98. See [Limitations](#limitations).

## Limitations

- **Gmail on a computer, in Chrome only.** Phish-i does not check email in the Gmail app, in Outlook or in other browsers. The banner depends on how Gmail's web page is built, so a Gmail redesign could break it until Phish-i is updated.
- **Sign-in is limited to testers** while Google's consent screen is in testing mode ([Quick start](#quick-start)).
- **False warnings on ordinary notices.** The model can still score normal service emails as "Danger", as the two examples in [Results](#results) show. Treat a warning as a reason to check, not as proof.
- **It misses some phishing.** On the FERB set it caught about 2 in 3 phishing emails. A low score is not a guarantee.
- **A hacked account you know looks safe.** If a sender you have written with before is hacked, its email still passes Gmail's sender check, so Phish-i caps the score at 29 ("Low risk"). A scammer who owns their own domain can also pass that check, which is why new domains are capped at 64, not lower ([`src/scoring/sender.js`](src/scoring/sender.js)).
- **The rules are hand-weighted.** The weights of the 27 warning signs are the team's judgement and have not been fitted to data ([`src/scoring/score.js`](src/scoring/score.js)). When the model cannot run, the rules-only result is less reliable, so it never shows "Danger".
- **Only well-known websites are protected from lookalikes.** A page is blocked only if it imitates one of the 10,000 most visited websites; fakes of smaller sites get at most a warning. Phishing pages on free hosting with names that do not look like a brand are caught only if they are already on the reported-phishing list, which can lag behind new attacks.
- **The website check needs the popular-websites list.** If the list cannot be downloaded and there is no saved copy, the check shows "Phish-i couldn't check this website".
- **Trackers must be on the list.** Trackers that are not on the Disconnect list, and tracking done by the website itself, are not blocked.
- **No large live test yet.** The model card lists live Gmail testing as still to do; all automatic tests use made-up emails.
- **Non-commercial data.** Two training sources are CC BY-NC 4.0, and the tracker rules are built from a CC BY-NC-SA 4.0 list, so commercial use needs a licence check ([Licences and credits](#licences-and-credits)).
- **The browser test suite is behind the code**: 7 of its 32 checks fail for the reasons in [Results](#results).

## Project layout and development

| Folder | What is in it | Its own documentation |
|---|---|---|
| [`manifest.json`](manifest.json), [`src/background.js`](src/background.js) | The extension's entry points | |
| [`src/gmail/`](src/gmail/), [`src/scoring/`](src/scoring/), [`src/content/`](src/content/) | Gmail sign-in and fetching, the warning signs and score, and the scripts inside the Gmail page | |
| [`src/classifier/`](src/classifier/) | Loads the email model in the offscreen document | |
| [`classifier/`](classifier/) | The email model release, its model card, and the scripts that download the training data | [model release](classifier/releases/tiny-hashed-links-v1/README.md), [data](classifier/data/README.md) |
| [`domains/`](domains/) | The website detector and its data | [detector](domains/backend/README.md), [tests](domains/tests/README.md) |
| [`src/block/`](src/block/) | The block page, the warning card and the reported-phishing list | |
| [`trackers/`](trackers/) | Tracker blocking, its rules and the script that builds them | [trackers](trackers/readme.md) |
| [`src/popup/`](src/popup/), [`src/learn/`](src/learn/), [`src/icons/`](src/icons/) | The popup, the Learn pages and the fish | |
| [`extension/ui/`](extension/ui/), [`design/`](design/) | The banner styles used in Gmail, a standalone popup design and design mock-ups (the last two are not loaded by the extension) | |
| [`tests/`](tests/), [`scripts/`](scripts/) | The tests and checks in [Testing](#testing), and the packaging script | |

**Making changes**
- Run the five commands in [Testing](#testing) before you open a pull request.
- `python3 scripts/package_extension.py` writes the Chrome Web Store zip. It uses an allow-list of files, so if you add a file the extension loads, add it there; `node scripts/check-imports.mjs` fails if you forget.
- To update the model's runtime, follow [`vendor/README.md`](classifier/releases/tiny-hashed-links-v1/vendor/README.md).
- `trackers/rules/tracker_rules.json` is generated: rebuild it with `trackers/scripts/build_tracker_rules.py` instead of editing it.

## Team

- [Edomias Zerihun](https://github.com/eddy090909)
- [Phone Kant](https://github.com/phonekant)
- [Caroline Tracy](https://github.com/CarolineTracy)
- [David Osorio](https://github.com/osoriodav2)
- [Maggie Ong](https://github.com/magla360)

## Licences and credits

**Phish-i's code** is licensed under the [GNU Affero General Public License v3.0](LICENSE). The data and third-party files below keep their own licences.

**Tracker data.** Tracker blocking uses the [Disconnect.me Tracker Protection list](https://disconnect.me/lists/basicfilter) by Disconnect, licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). [`trackers/rules/tracker_rules.json`](trackers/rules/tracker_rules.json) and [`trackers/data/entity_map.json`](trackers/data/entity_map.json) are built from it and fall under that licence, separate from the AGPL-3.0 code licence.

**Popular-websites ranking.** The website check uses the [Tranco list](https://tranco-list.eu/): V. Le Pochat et al., "Tranco: A Research-Oriented Top Sites Ranking Hardened Against Manipulation", NDSS 2019. Tranco combines rankings that have their own terms: Majestic (CC BY 3.0), Chrome UX Report (CC BY-SA 4.0), Cloudflare Radar (CC BY-NC 4.0) and Cisco Umbrella (free).

**Reported phishing sites.** [Phishing Army](https://phishing.army/), whose terms say: "Free for personal and individual use." Each user's browser downloads it.

**Third-party code in the repository:**

| Component | Used for | Version | Licence |
|---|---|---|---|
| [ONNX Runtime Web](classifier/releases/tiny-hashed-links-v1/vendor/onnxruntime-web/LICENSE) | Running the email model | 1.31.1 | MIT |
| [@huggingface/tokenizers](classifier/releases/tiny-hashed-links-v1/vendor/tokenizers/LICENSE) | Splitting email text into model input | 0.2.0 | Apache-2.0 |
| [unconfusables](domains/backend/unconfusables/README.md) | Spotting lookalike letters from other alphabets | 0.1.2 | MIT |
| [Public Suffix List](domains/data/public-suffix-list.LICENSE) | Finding the owner part of a website address | 2026-12-05 | MPL-2.0 |

**Email data.** The training and test emails come from the collections credited in [docs/DATASETS.md](docs/DATASETS.md), under CC BY 4.0 and CC BY-NC 4.0, plus one source that states no licence. The separate benchmark is the Phishing Validation Emails Dataset v3 by Miltchev, Rangelov and Genchev (CC BY 4.0).
