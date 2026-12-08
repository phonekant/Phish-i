# Datasets

This page lists the datasets and lists that Phish-i was trained on, tested on or uses while it runs: where they come from, how big they are, their licences, and what they are used for. The [README](../README.md#datasets) has a summary.

Two words are used throughout:

- **Caught**: the share of phishing emails that the model scored 65 or more, the score where Phish-i shows "Danger".
- **False warning**: the share of emails that are not phishing but still scored 65 or more.

## Contents

- [Email model: training data](#email-model-training-data)
- [Email model: test sets](#email-model-test-sets)
- [Website check: lists](#website-check-lists)
- [Tracker blocking: list](#tracker-blocking-list)
- [Test data that the project wrote](#test-data-that-the-project-wrote)

## Email model: training data

### Public email corpora

The email model was trained on public collections of real and AI-written phishing, spam and normal email. `python3 classifier/data/fetch_datasets.py` downloads them (about 1.5 GB) and merges them into `classifier/data/emails.csv` (about 430 MB). Neither file is in git. [`classifier/data/README.md`](../classifier/data/README.md) has the columns, the cleaning steps and the row count of every source; the totals are below.

| Source | What it contains | Licence |
|---|---|---|
| [Phishing Email Curated Datasets](https://zenodo.org/records/8339691) (Champa et al.) | Nazario 2015–2022, Nigerian Fraud, SpamAssassin, Enron, Ling-Spam, CEAS 2008, TREC 2005–2007 | CC BY 4.0 |
| [Nazario phishing corpus](https://monkey.org/~jose/phishing/) | Phishing emails from 2023, 2024 and 2025 | CC BY 4.0 |
| [phishing_pot](https://github.com/rf-peixoto/phishing_pot) | Real phishing emails caught by honeypot addresses | CC BY-NC 4.0 |
| [PhishFuzzer](https://github.com/DataPhish/PhishFuzzer) | Phishing, spam and normal emails, each written by a person and rewritten by a language model | CC BY-NC 4.0 |
| [AI-generated phishing emails](https://people.cs.ksu.edu/~lshamir/data/ai_phishing/) (Eze and Shamir, 2024) | Phishing emails written by a language model | Not stated by the source |

| Phishing | Spam | Normal | Total |
|---:|---:|---:|---:|
| 25,093 | 101,150 | 115,236 | 241,479 |

These counts are copied from `classifier/data/README.md`. They were not counted again for this page, because that needs the full 1.5 GB download.

Duplicate emails (same subject and body) and mail-program records are removed. Rows that are versions of the same email share a `group` and must stay on the same side of a split.

Two of the sources (phishing_pot and PhishFuzzer) do not allow commercial use (CC BY-NC 4.0). Because the model learned from them, using Phish-i commercially needs a licence check first.

### Modern company mail (added 7 December 2026)

The first model warned on many real receipts, statements and account emails, because most of the normal mail it learned from was written between 2001 and 2008. Phone retrained the model's last layers with newer normal mail ([model card](../classifier/releases/tiny-hashed-links-v1/model-card.json), `training_update`):

| Source | Emails |
|---|---:|
| Really Good Emails gallery: account and payment emails | 1,621 |
| Really Good Emails gallery: other emails | 997 |
| Apache announcements | 3,689 |

The repository does not state a licence for this mail.

This mail was split by brand, 70% for training, 15% for validation and 15% for testing, so no brand appears in more than one part. The test part is `modern_company_mail_test` below.

## Email model: test sets

All results below are in the [model card](../classifier/releases/tiny-hashed-links-v1/model-card.json). The model card itself warns that these sets "have been reused during development", so they are not a fair estimate of accuracy in a real inbox.

| Test set | Emails | Phishing | Not phishing | Caught | False warnings |
|---|---:|---:|---:|---|---|
| `test`: emails held back from the training collections above | 13,618 | 2,626 | 10,992 | 94.8% (2,489) | 0.09% (10) |
| `modern_company_mail_test`: recent company mail from brands not seen in training | 856 | 0 | 856 | | 1.3% (11) |

**Additional evaluation sets.** The model card also reports these sets. For FERB and Diagnostic the model saw only the links written in the email text.

| Test set | Emails | Phishing | Not phishing | Caught | False warnings |
|---|---:|---:|---:|---|---|
| FERB | 9,480 | 4,708 | 4,772 | 66.0% (3,106) | 3.1% (150) |
| Diagnostic | 2,000 | 1,000 | 1,000 | 93.5% (935) | 15.8% (158) |
| `campus_test` | 271 | 271 | 0 | 80.4% (218) | |
| `finance_test` | 84 | 52 | 32 | 92.3% (48) | 0% (0) |

### Separate benchmark: Phishing Validation Emails v3

`python3 classifier/data/fetch_benchmark.py` downloads the [Phishing Validation Emails Dataset v3](https://doi.org/10.5281/zenodo.23954793) (Miltchev, Rangelov and Genchev, 2026, CC BY 4.0), checks it against fixed checksums, and writes `classifier/data/benchmark.csv`. It must never be used for training or for choosing thresholds.

| Part | Phishing | Normal |
|---|---:|---:|
| `Validation_v3_generated` (52 templates) | 977 | 923 |
| `Validation_v3_original` (email and SMS) | 23 | 77 |
| **Total** | **1,000** | **1,000** |

### Model export checks

[`synthetic-checks.json`](../classifier/releases/tiny-hashed-links-v1/synthetic-checks.json) has six made-up emails (empty, a receipt, a password request, Unicode text, a long email, and one with links and attachment names). They check that the browser version of the model gives the same score as the original Python model. They test the export, not detection.

## Website check: lists

| List | What it is used for | Size | How Phish-i gets it | Licence or terms |
|---|---|---|---|---|
| [Tranco top sites](https://tranco-list.eu/) (with subdomains) | The popular websites that a page is compared with; the top 10,000 decide what gets blocked | The latest daily list | Downloaded by each browser, kept for 24 hours | Combines rankings with their own terms: Majestic (CC BY 3.0), Chrome UX Report (CC BY-SA 4.0), Cloudflare Radar (CC BY-NC 4.0), Cisco Umbrella (free). Cite Le Pochat et al., NDSS 2019 |
| [Phishing Army extended blocklist](https://phishing.army/) | Reported phishing sites, collected from PhishTank, OpenPhish, CERT.PL and others | The live list | Downloaded by each browser, kept for 4 hours | The repository quotes the list's terms: "Free for personal and individual use." |
| [`known-phishing-domains.js`](../domains/data/known-phishing-domains.js) | A small built-in list of known phishing domains | — | In the repository | — |
| [Public Suffix List](https://publicsuffix.org/list/) | Finding the owner part of an address (`example.co.uk`, not `co.uk`) | Version 2026-12-05 | In the repository | MPL 2.0 ([licence file](../domains/data/public-suffix-list.LICENSE)) |

Hosts on the Phishing Army list that are among the 100,000 most visited sites are not blocked, because the list also contains real services that scammers misuse ([`src/block/phishing-list.js`](../src/block/phishing-list.js)).

## Tracker blocking: list

| List | What it is used for | Size | Licence |
|---|---|---|---|
| [Disconnect.me Tracker Protection list](https://disconnect.me/lists/basicfilter), by Disconnect | The tracker domains that are blocked, and the company each belongs to | 3,603 domains: 2,760 advertising, 521 analytics, 252 fingerprinting, 37 social and 33 cryptomining | CC BY-NC-SA 4.0 |

`trackers/scripts/build_tracker_rules.py` turns the list into Chrome blocking rules (`trackers/rules/tracker_rules.json`) and a domain-to-company table (`trackers/data/entity_map.json`). Both files are in the repository, so the list is not downloaded while the extension runs. Both are built from the Disconnect list and fall under its CC BY-NC-SA 4.0 licence, separate from Phish-i's AGPL-3.0 code licence.

## Test data that the project wrote

- **Website check:** [`domains/tests/detector.test.js`](../domains/tests/detector.test.js) has hand-written addresses that must or must not be flagged, including the built-in known phishing domains, lookalikes of each kind, and real sites that must not raise a warning. It runs as 509 tests.
- **Extension tests:** the Node and browser tests use made-up emails and addresses; see [Testing](../README.md#testing).
