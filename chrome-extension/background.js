chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'open-action-editor',
    title: 'Open Action Video Editor',
    contexts: ['all'],
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'open-action-editor') {
    chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
  }
});
