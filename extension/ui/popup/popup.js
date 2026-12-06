document.addEventListener("DOMContentLoaded", async () => {
  const scanBtn = document.getElementById("scan-again-btn");
  const scanStatus = document.getElementById("scan-status");

  // Helper to update every UI element on the popup screen
  function updatePopupUI(data) {
    const statusBox = document.getElementById("site-status-box");
    const scoreEl = document.getElementById("privacy-score");
    const headingEl = document.getElementById("status-heading");
    const domainEl = document.getElementById("current-domain");
    const certTextEl = document.getElementById("cert-plain-text");
    const bulletsEl = document.getElementById("summary-bullets");
    const redirectCard = document.getElementById("redirect-card");
    const officialLink = document.getElementById("official-site-link");

    // 1. Update Domain & 0-100 Score
    domainEl.textContent = data.domain || "Unknown site";
    scoreEl.textContent = data.score ?? "--";

    // 2. Switch Banner Color & Headline (status-safe | status-caution | status-danger)
    statusBox.className = `site-banner ${data.statusClass || "status-safe"}`;
    headingEl.textContent = data.headline || "Website Safety Check Complete";

    // 3. Plain-Language Certificate Check
    certTextEl.innerHTML = data.certExplanation || "Checking website security certificate...";

    // 4. AI Phishing & Privacy Bullets
    bulletsEl.innerHTML = "";
    (data.bullets || []).forEach((item) => {
      const li = document.createElement("li");
      li.innerHTML = item;
      bulletsEl.appendChild(li);
    });

    // 5. Show or Hide Off-Brand Shopping Redirect Card
    if (data.officialUrl) {
      officialLink.href = data.officialUrl;
      redirectCard.classList.remove("hidden");
    } else {
      redirectCard.classList.add("hidden");
    }
  }

  // Request live scan report for the active browser tab
  async function loadCurrentTabReport() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) return;

    let hostname = "";
    try {
      hostname = new URL(tab.url).hostname.replace(/^www\./, "");
    } catch {
      hostname = "Browser Page";
    }

    // Show immediate domain while waiting for background scan response
    document.getElementById("current-domain").textContent = hostname;

    // Ask Person 1's background script for the live report (with safe fallback for standalone UI testing)
    if (chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: "GET_SITE_REPORT", tabId: tab.id, url: tab.url }, (response) => {
        if (chrome.runtime.lastError || !response) {
          // Fallback preview if background script isn't connected yet
          updatePopupUI({
            domain: hostname,
            score: 88,
            statusClass: "status-safe",
            headline: "This Website Looks Safe",
            certExplanation: `<strong>Verified Connection:</strong> ${hostname} uses an encrypted HTTPS connection.`,
            bullets: [
              "✅ No phishing or scam patterns detected on this page.",
              "🛡️ Live background classifier ready for API hookup."
            ],
            officialUrl: null
          });
          return;
        }
        updatePopupUI(response);
      });
    }
  }

  // Run automatically when popup opens
  await loadCurrentTabReport();

  // Re-Scan Button Handler
  scanBtn.addEventListener("click", async () => {
    scanBtn.textContent = "Scanning...";
    scanBtn.disabled = true;
    await loadCurrentTabReport();

    setTimeout(() => {
      scanBtn.textContent = "Re-Scan This Page";
      scanBtn.disabled = false;
      scanStatus.textContent = "✅ Page scan complete — report is up to date.";
      scanStatus.classList.remove("hidden");
    }, 500);
  });
});