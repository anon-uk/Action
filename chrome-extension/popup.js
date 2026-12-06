const launchBtn = document.getElementById('launch-btn');

launchBtn?.addEventListener('click', async () => {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    window.close();
  } catch (err) {
    console.error('Failed to launch Action editor tab:', err);
  }
});
