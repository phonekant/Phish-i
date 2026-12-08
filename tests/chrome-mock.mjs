// A small in-memory chrome.* mock for Node tests. storage.*.set/remove fire storage.onChanged
// like Chrome does, and chrome.action calls are recorded per tab. Like Chrome, a chrome.action call
// with a callback calls it with chrome.runtime.lastError set (or unset), and one without returns a
// promise. A tab id in `closed` fails with "No tab with id"; `fail(message)` makes every call fail.
export function installChromeMock() {
  const listeners = {};
  const event = (name) => ({
    addListener: (fn) => (listeners[name] ??= []).push(fn),
    removeListener: (fn) => { listeners[name] = (listeners[name] ?? []).filter((f) => f !== fn); },
    hasListeners: () => (listeners[name] ?? []).length > 0,
  });
  const fire = (name, ...args) => (listeners[name] ?? []).map((fn) => fn(...args));

  const area = (areaName) => {
    const data = new Map();
    return {
      data,
      async get(key) {
        if (key == null) return Object.fromEntries(data);
        const keys = Array.isArray(key) ? key : typeof key === "string" ? [key] : Object.keys(key);
        return Object.fromEntries(keys.filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))]));
      },
      async set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          changes[k] = { oldValue: data.get(k), newValue: structuredClone(v) };
          data.set(k, structuredClone(v));
        }
        fire("storage.onChanged", changes, areaName);
      },
      async remove(key) {
        const changes = {};
        for (const k of [].concat(key)) if (data.has(k)) { changes[k] = { oldValue: data.get(k) }; data.delete(k); }
        if (Object.keys(changes).length) fire("storage.onChanged", changes, areaName);
      },
    };
  };

  const badge = {}; // tabId -> { text, color, path } ; "default" for calls without tabId
  const slot = (tabId) => (badge[tabId ?? "default"] ??= {});
  const closed = new Set();
  let failure = null;
  const actionCall = (apply) => (details, callback) => {
    const message = failure ?? (closed.has(details.tabId) ? `No tab with id: ${details.tabId}.` : null);
    if (!message) apply(details);
    if (typeof callback !== "function") return message ? Promise.reject(new Error(message)) : Promise.resolve();
    queueMicrotask(() => {
      globalThis.chrome.runtime.lastError = message ? { message } : undefined;
      try { callback(); } finally { delete globalThis.chrome.runtime.lastError; }
    });
  };
  const tabs = new Map();

  globalThis.chrome = {
    runtime: { id: "test", onMessage: event("runtime.onMessage"), getURL: (p) => `chrome-extension://test/${p}`, sendMessage: async () => undefined, getContexts: async () => [] },
    storage: { local: area("local"), session: area("session"), onChanged: event("storage.onChanged") },
    action: {
      setBadgeText: actionCall(({ tabId, text }) => { slot(tabId).text = text; }),
      setBadgeBackgroundColor: actionCall(({ tabId, color }) => { slot(tabId).color = color; }),
      setIcon: actionCall(({ tabId, path }) => { slot(tabId).path = path; }),
    },
    tabs: {
      onRemoved: event("tabs.onRemoved"), onUpdated: event("tabs.onUpdated"),
      sendMessage: async () => undefined,
      query: async () => [...tabs.values()], get: async (id) => tabs.get(id),
    },
  };
  return { listeners, fire, badge, tabs, closed, fail: (message) => { failure = message; }, mood: (tabId) => badge[tabId]?.path?.[16]?.match(/fish-(\w+)-16/)?.[1] };
}
