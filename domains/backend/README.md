# Domain detection backend

This folder contains the hostname analysis algorithm used by Phish-i to identify possible domain spoofing. The detector compares a visited hostname with trusted hostnames and returns a verdict, a heuristic risk score, evidence by detection type, and the trusted domains that may be impersonated.

The detector analyzes the full hostname, including subdomains. It normalizes hostnames before comparison, converts names with Unicode chracters for analysis, and uses the Public Suffix List (PSL) to identify registrable-domain boundaries where needed.

## Focus and scope

The project focuses on signals in the domain name itself. The current scope covers:

- **Typosquatting:** a hostname that is close in spelling to a trusted hostname.
  - Example: amazen.com (trusted hostname: amazon.com)
- **Homographsquatting:** a hostname that imitates a trusted hostname or brand label by replacing one or more characters with visually similar Unicode characters.
  - Example: micrøsoft.com (trusted hostname: microsoft.com)
- **Combosquatting:** a trusted brand name combined with recognized additional terms, including terms joined directly to the brand or separated by hyphens. Some examples of these terms are: support, login, help, billing, and security.
  - Example: billing-apple.com (trusted hostname: apple.com)
- **Levelsquatting:** a trusted hostname or brand label embedded in the subdomain portion of a different registrable domain.
  - Example: nytimes.com.evil.net (trusted hostname: nytimes.com)

In addition, the project checks for phishing domains associated with the 50 most impersonated brands, using one commonly observed phishing domain for each brand. This data is stored in `../data/known-phishing-domains.js` and is from [Cloudflare's 50 most impersonated brands](https://blog.cloudflare.com/50-most-impersonated-brands-protect-phishing/).

## Assumptions

- **Tranco is the trusted-domain baseline.** The extension downloads the latest Tranco list with subdomains enabled and caches it locally. Tranco is a daily ranking of the top 1 million most popular websites worldwide, and its subdomains version includes subdomains alongside their parent domains, for up to 1 million ranked entries. Tranco is the best broad reference list selected for this project, but it is not ground truth in the sense of proving that every listed site is legitimate. It may contain malicious sites and may omit legitimate sites, especially new or less popular ones.
- **The Public Suffix List describes domain boundaries.** The local Public Suffix List data is used to distinguish registrable domains from subdomains. This copy was retrieved on December 6th, 2026, and is located at `../data/public-suffix-list.js`. It can be updated it needed.
- **Matching evidence is a heuristic.** Similarity, a shared UTS #39 skeleton, a recognized combo term (a term used in combosquatting), or a brand in a subdomain can indicate impersonation, but none of these signals alone proves malicious intent.
- **Risk scores are prioritization values, not probabilities.** The score thresholds are research choices and should be evaluated against representative benign and malicious examples.

## What this code does not cover

This extension's domain detector does not assess every way a site could be deceptive. Some techniques it does not cover include:

- Analyzing the UI of a website.
- Examining a website's registration information.
- TLD squatting, which is where the TLD (top-level domain) of a trusted domain is changed.
  - Example: ebay.net (trusted domain: ebay.com)
- Websites that combine the names of multiple legitimate brands to create misleading domain names.
  - Example: microsoft-openai.com (trusted domains: microsoft.com, openai.com)
- Soundsquatting: A domain name that sounds identical or very similar (a homophone) to a legitimate trusted brand or website, even though it is spelled differently.
  - Example: 4ever21.com (trusted domain: forever21.com)

Note that these examples are not a complete list of limitations.

## Detection methods

| Detection type | Method used |
| --- | --- |
| Hostname normalization | Lowercases DNS names, removes a trailing root dot, accepts URL input, and converts Unicode internationalized hostnames to their ASCII/Punycode form. UTS #39 skeletons are generated from the decoded Unicode hostname. |
| Trusted-domain lookup | Uses the latest Tranco list with subdomains enabled. An exact hostname in the trusted list is treated as trusted and returns a zero risk score before lookalike checks. |
| Typosquatting | Compares the visited hostname's UTS #39 skeleton with trusted hostname skeletons using normalized Damerau–Levenshtein similarity. The default minimum similarity is `0.85`, configurable by the caller; results are capped at 10 by default. |
| Homographsquatting | Uses UTS #39 skeleton equality for full hostnames and compares hostname labels with trusted brand labels. A separate custom visual-lookalike result applies the ASCII `0`/`o` equivalence; that result is lower confidence than a standard UTS #39 match. |
| Combosquatting | Looks for recognized additional terms in labels around a trusted brand. Terms can be joined or hyphenated. Brand matching supports exact UTS #39 skeletons, the custom `0`/`o` lookalike skeleton, and a one-edit Damerau–Levenshtein match for brands at least six characters long. Term matching can also use skeletons. The term set is based in part on the Akamai keyword source below and includes terms used in real domain spoofing websites. |
| Levelsquatting | Uses Public Suffix List boundaries to distinguish subdomains from the registrable domain. It reports a full trusted hostname embedded in subdomains as stronger evidence and a trusted brand label alone in a subdomain as weaker evidence. |
| Known phishing list | Looks for an exact normalized hostname in `../data/known-phishing-domains.js` and includes that entry's legitimate domain in the impersonation results. |
| Risk assessment | `riskScorer.js` combines evidence using fixed heuristic priorities. Standard homograph evidence scores highest; levelsquatting, typo, combo, and custom visual-lookalike evidence have their own score bands. These values are not calibrated likelihoods. |

The detector runs the available checks and returns evidence in separate result fields. The final verdict and score summarize the strongest applicable signal; they do not mean that only one check ran.

## Tests

Tests for all the logic in this folder are located in `../data/detector.test.js`.

## Data and research sources

- **UTS #39 confusables:** The project uses a bundled local copy because the extension cannot import the package directly in its Chrome extension context. The upstream package reference is [unconfusables on jsDelivr](https://www.jsdelivr.com/package/npm/unconfusables?utm_source=chatgpt.com).
- **Trusted-domain list:** [Tranco API documentation](https://tranco-list.eu/api_documentation). The backend requests the latest list with subdomains enabled.
- **Public Suffix List:** [publicsuffix.org/list](https://publicsuffix.org/list/). The local project data is the snapshot dated December 6th, 2026, and is located at `../data/public-suffix-list.js`.
- **50 most impersonated brands:** [Cloudflare's 50 most impersonated brands](https://blog.cloudflare.com/50-most-impersonated-brands-protect-phishing/). This list provided the 50 most impersonated brands, along with one commonly observed phishing domain associated with each brand. Domains are checked against this data in addition to going through all the other checks associated with this algorithm. This data is located at `../data/known-phishing-domains.js`.
- **Combosquatting terms:** [Akamai Security Research's cybersquatting keywords CSV](https://github.com/akamai/akamai-security-research/blob/main/cybersquatting/Keywords.csv). This project drew on Akamai Security Research's list of commonly used combosquatting terms and added these terms to `combosquatting.js`.
- **Phishing-domain examples:** [Greyphish live feed](https://greyphish.com/live) was used to find example domains for research and testing.
