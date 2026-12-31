// 由扩展后台加载。密钥仅从当前浏览器会话读取，不接收页面传入的地址或凭据。
// https://learn.microsoft.com/azure/ai-services/translator/text-translation/reference/v3/translate
globalThis.AzureClient = (() => {
  'use strict';

  function language(code) {
    if (typeof code !== 'string' || !/^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(code)) {
      throw new Error('请选择有效的翻译语言。');
    }
    if (/^zh(?:-cn|-sg|-hans)?$/i.test(code)) return 'zh-Hans';
    if (/^zh-(tw|hk|mo|hant)$/i.test(code)) return 'zh-Hant';
    return code;
  }

  function serviceError(status) {
    switch (status) {
      case 400: return 'Azure 无法处理这批文本，请检查源语言和目标语言。';
      case 401: return 'Azure 验证失败，请核对翻译资源的密钥和区域。';
      case 403: return 'Azure 拒绝访问，请检查资源权限和剩余免费额度。';
      case 408: return 'Azure 暂时无法完成翻译，请稍后再试。';
      case 413: return '这批文本超过 Azure 的请求大小限制。';
      case 429: return '已达到 Azure 请求限额，请稍后再试或检查可用额度。';
      default: return 'Azure 翻译请求失败（HTTP ' + status + '），请稍后再试。';
    }
  }

  async function translate(texts, from, to, signal) {
    signal?.throwIfAborted();
    // 插件自己采用的小批次上限，长度按 UTF-16 计。
    if (!Array.isArray(texts) || texts.length > 40 ||
        texts.some(t => typeof t !== 'string' || !t.trim()) ||
        texts.reduce((n, t) => n + t.length, 0) > 9000) {
      throw new Error('翻译批次不符合要求，每批最多 40 段、9000 个 UTF-16 代码单元。');
    }
    if (texts.length === 0) return [];
    const url = new URL('https://api.cognitive.microsofttranslator.com/translate');
    url.searchParams.set('api-version', '3.0');
    url.searchParams.set('to', language(to));
    if (from !== 'auto') url.searchParams.set('from', language(from));

    const { azureRegion, engine } = await chrome.storage.local.get(['azureRegion', 'engine']);
    const { azureKey } = await chrome.storage.session.get('azureKey');
    signal?.throwIfAborted();
    if (engine !== 'azure') throw new Error('未启用 Azure 翻译，请重新选择翻译方式。');
    const key = typeof azureKey === 'string' ? azureKey.trim() : '';
    const region = typeof azureRegion === 'string' ? azureRegion.trim().toLowerCase() : '';
    if (!/^[\x21-\x7e]+$/.test(key)) throw new Error('请在设置中填写有效的 Azure 翻译密钥。');
    const headers = { 'Content-Type': 'application/json', 'Ocp-Apim-Subscription-Key': key };
    if (region && region !== 'global') {
      if (!/^[a-z0-9-]+$/.test(region)) throw new Error('请填写 Azure 区域代码，例如 eastasia。');
      headers['Ocp-Apim-Subscription-Region'] = region;
    }

    // 同时限制建立连接和读取响应的时间。中途失败时不重发，以免重复消耗额度。
    const timeout = AbortSignal.timeout(25000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response, data;
    try {
      response = await fetch(url.href, {
        method: 'POST', headers, credentials: 'omit', redirect: 'error',
        cache: 'no-store', referrerPolicy: 'no-referrer', signal: requestSignal,
        body: JSON.stringify(texts.map(Text => ({ Text })))
      });
      if (response.ok) data = await response.json();
    } catch {
      signal?.throwIfAborted();
      if (timeout.aborted) throw new Error('Azure 翻译请求超时，请检查网络后再试。');
      if (response) throw new Error('无法读取 Azure 翻译结果，请稍后再试。');
      throw new Error('无法连接 Azure，请检查网络和扩展的站点访问权限。');
    }
    signal?.throwIfAborted();
    if (!response.ok) throw new Error(serviceError(response.status));
    if (!Array.isArray(data) || data.length !== texts.length ||
        data.some(item => typeof item?.translations?.[0]?.text !== 'string')) {
      throw new Error('Azure 返回的译文不完整，请稍后再试。');
    }
    return data.map(item => item.translations[0].text);
  }

  return Object.freeze({ translate });
})();
