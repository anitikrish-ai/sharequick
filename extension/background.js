const DEFAULT_SERVER_URL = 'http://localhost:3000';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'qs-save-page',
    title: 'Save page to QuickSave',
    contexts: ['page'],
  });
  chrome.contextMenus.create({
    id: 'qs-save-selection',
    title: 'Save selected text to QuickSave',
    contexts: ['selection'],
  });
  chrome.contextMenus.create({
    id: 'qs-save-link',
    title: 'Save link to QuickSave',
    contexts: ['link'],
  });
});

async function getConfig() {
  const data = await chrome.storage.local.get(['serverUrl', 'authToken', 'offlineQueue']);
  return {
    serverUrl: (data.serverUrl || DEFAULT_SERVER_URL).replace(/\/+$/, ''),
    authToken: data.authToken || '',
    offlineQueue: Array.isArray(data.offlineQueue) ? data.offlineQueue : [],
  };
}

async function sendToQuickSave(payload) {
  const { serverUrl, authToken, offlineQueue } = await getConfig();
  if (!authToken) {
    // Open web share capture route as fallback when token is not yet configured
    const qs = new URLSearchParams({
      title: payload.title || '',
      url: payload.url || '',
      text: payload.content || '',
    });
    chrome.tabs.create({ url: `${serverUrl}/share?${qs.toString()}` });
    return { queued: false, openedTab: true };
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
    if (!res.ok && res.status !== 409) {
      throw new Error(`HTTP ${res.status}`);
    }
    return { ok: true, duplicate: res.status === 409 };
  } catch {
    const updatedQueue = [...offlineQueue, { ...payload, source: 'extension', queuedAt: Date.now() }];
    await chrome.storage.local.set({ offlineQueue: updatedQueue });
    return { queued: true };
  }
}

async function flushOfflineQueue() {
  const { serverUrl, authToken, offlineQueue } = await getConfig();
  if (!authToken || offlineQueue.length === 0) return;

  const remaining = [];
  for (const item of offlineQueue) {
    try {
      const res = await fetch(`${serverUrl}/api/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(item),
      });
      if (!res.ok && res.status !== 409) remaining.push(item);
    } catch {
      remaining.push(item);
    }
  }
  await chrome.storage.local.set({ offlineQueue: remaining });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'qs-save-selection' && info.selectionText) {
    await sendToQuickSave({
      title: tab?.title ? `Clip from ${tab.title}` : 'Web Selection',
      content: info.selectionText,
      url: tab?.url || null,
    });
  } else if (info.menuItemId === 'qs-save-link' && info.linkUrl) {
    await sendToQuickSave({
      content: info.linkUrl,
      url: info.linkUrl,
    });
  } else if (info.menuItemId === 'qs-save-page' && tab?.url) {
    await sendToQuickSave({
      title: tab.title || undefined,
      content: tab.url,
      url: tab.url,
    });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'quick-save-tab') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      await sendToQuickSave({
        title: tab.title || undefined,
        content: tab.url,
        url: tab.url,
      });
    }
  }
});

chrome.runtime.onStartup.addListener(() => {
  void flushOfflineQueue();
});
