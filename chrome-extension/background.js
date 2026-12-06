const CONTEXT_MENU_ID = 'open-action-editor';

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Open Action Video Editor',
      contexts: ['all'],
    });
  } catch (err) {
    console.error('Failed to register context menu:', err);
  }
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    await chrome.action.setBadgeText({ text: 'OPEN' });
    await chrome.action.setBadgeBackgroundColor({ color: '#1b4b91' });
    setTimeout(async () => {
      try {
        await chrome.action.setBadgeText({ text: '' });
      } catch {
        // SW may have suspended
      }
    }, 1500);
  } catch (err) {
    console.error('Failed to open Action editor tab:', err);
  }
});
