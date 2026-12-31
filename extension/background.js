'use strict';
importScripts('azure.js');

// 不把本地设置和密钥暴露给内容脚本。服务工作线程每次启动都会重新设定。
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
// 从早期本地版升级时不要保留长期密钥。
chrome.runtime.onInstalled.addListener(() => chrome.storage.local.remove('azureKey'));
const pending = new Map();
const endpoint = 'https://api.cognitive.microsofttranslator.com/*';
let creating;
async function localEnglish(texts, signal) {
  if (!creating) {
    creating = (async () => {
      if (!await chrome.offscreen.hasDocument()) {
        await chrome.offscreen.createDocument({
          url:'offline.html', reasons:['WORKERS'],
          justification:'在本机工作线程中运行随扩展附带的英译中模型。'
        });
      }
    })().finally(()=>{ creating = null; });
  }
  await creating;
  signal.throwIfAborted();
  const reply = await chrome.runtime.sendMessage({kind:'lines:offline', texts});
  if (!reply?.values) throw Error(reply?.error || '离线翻译组件无法启动，请重新加载扩展。');
  return reply.values;
}

async function translate(message, signal) {
  const { engine, from, to, texts } = message;
  if (!Array.isArray(texts) || !texts.length || texts.length > 40 ||
      !texts.every(text => typeof text === 'string' && text.length <= 9000) ||
      texts.reduce((n, text) => n + text.length, 0) > 9000) throw Error('文本批次过大。');
  if (engine === 'offline' && from === 'en' && to === 'zh') return localEnglish(texts,signal);
  if (engine === 'azure') {
    if (!await chrome.permissions.contains({ origins: [endpoint] })) {
      throw Error('请在扩展设置中允许访问 Azure 翻译服务。');
    }
    return AzureClient.translate(texts, from, to, signal);
  }
  // 普通 HTTP 页或站点策略可能禁用页面内的 Translator，在扩展自身的上下文中处理。
  if (engine !== 'local' || !self.Translator) throw Error('此页不能使用本机翻译，请尝试 HTTPS 网页或更新 Edge。');
  const pair = { sourceLanguage: from, targetLanguage: to };
  let session;
  try {
    if (await Translator.availability(pair) === 'available') {
      session = await Translator.create({ ...pair, signal });
      const results = [];
      for (const text of texts) results.push(await session.translate(text, { signal }));
      return results;
    }
  } catch {
    signal.throwIfAborted();
  } finally {
    session?.destroy();
  }
  throw Error('无法在此页面启动本机模型。请用最新版 Edge 打开 HTTPS 网页后重试。');
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0 || !msg) return;
  const id = sender.documentId || sender.tab.id;
  if (msg.kind === 'lines:cancel') {
    const entry = pending.get(id);
    if (entry?.run === msg.run) entry.ctrl.abort();
    return;
  }
  if (msg.kind !== 'lines:translate') return;
  pending.get(id)?.ctrl.abort();
  const ctrl = new AbortController();
  pending.set(id, { run: msg.run, ctrl, tabId: sender.tab.id });
  translate(msg, ctrl.signal).then(
    values => respond({ values }),
    error => respond({ error: error.name === 'AbortError' ? '翻译已停止。' : error.message })
  ).finally(() => {
    if (pending.get(id)?.ctrl === ctrl) pending.delete(id);
  });
  return true;
});
chrome.tabs.onRemoved.addListener(tabId => {
  for (const job of pending.values()) if (job.tabId === tabId) job.ctrl.abort();
});

