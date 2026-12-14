const DEFAULT_SERVER_URL = 'http://localhost:3000';

const serverUrlInput = document.getElementById('server-url');
const authTokenInput = document.getElementById('auth-token');
const customInput = document.getElementById('custom-input');
const statusMsg = document.getElementById('status-msg');

async function loadSettings() {
  const data = await chrome.storage.local.get(['serverUrl', 'authToken']);
  serverUrlInput.value = data.serverUrl || DEFAULT_SERVER_URL;
  authTokenInput.value = data.authToken || '';
}

function setStatus(msg, isError = false) {
  statusMsg.textContent = msg;
  statusMsg.style.color = isError ? '#dc2626' : '#0d9488';
}

async function saveItem(payload) {
  const serverUrl = (serverUrlInput.value || DEFAULT_SERVER_URL).replace(/\/+$/, '');
  const authToken = authTokenInput.value.trim();

  if (!authToken) {
    const qs = new URLSearchParams({
      title: payload.title || '',
      url: payload.url || '',
      text: payload.content || '',
    });
    chrome.tabs.create({ url: `${serverUrl}/share?${qs.toString()}` });
    return;
  }

  try {
    const res = await fetch(`${serverUrl}/api/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ ...payload, source: 'extension' }),
    });
    if (res.status === 409) {
      setStatus('Already saved in your library.');
      return;
    }
    if (!res.ok) {
      throw new Error('Could not save item.');
    }
    setStatus('Saved to QuickSave.');
    customInput.value = '';
  } catch {
    const data = await chrome.storage.local.get(['offlineQueue']);
    const queue = Array.isArray(data.offlineQueue) ? data.offlineQueue : [];
    queue.push({ ...payload, source: 'extension', queuedAt: Date.now() });
    await chrome.storage.local.set({ offlineQueue: queue });
    setStatus('Offline: queued for automatic sync.');
  }
}

document.getElementById('save-tab-btn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) {
    setStatus('No active URL found.', true);
    return;
  }
  await saveItem({ title: tab.title || undefined, content: tab.url, url: tab.url });
});

document.getElementById('save-custom-btn').addEventListener('click', async () => {
  const text = customInput.value.trim();
  if (!text) {
    setStatus('Paste or enter content first.', true);
    return;
  }
  await saveItem({ content: text });
});

document.getElementById('save-settings-btn').addEventListener('click', async () => {
  await chrome.storage.local.set({
    serverUrl: serverUrlInput.value.trim() || DEFAULT_SERVER_URL,
    authToken: authTokenInput.value.trim(),
  });
  setStatus('Connection settings saved.');
});

document.getElementById('open-library-btn').addEventListener('click', () => {
  const serverUrl = (serverUrlInput.value || DEFAULT_SERVER_URL).replace(/\/+$/, '');
  chrome.tabs.create({ url: serverUrl });
});

void loadSettings();
