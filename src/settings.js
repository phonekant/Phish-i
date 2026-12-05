// User settings, shared by the popup and the background worker.
// They are in chrome.storage.local, so they stay after Chrome closes.
export const SETTINGS_KEY = "phishiSettings";
export const DEFAULT_SETTINGS = { enabled: true, email: true, website: true, trackers: true };

export async function getSettings() {
  const { [SETTINGS_KEY]: saved } = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function setSettings(changes) {
  const next = { ...(await getSettings()), ...changes };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}
