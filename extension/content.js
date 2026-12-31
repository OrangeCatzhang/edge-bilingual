(() => {
  'use strict';
  if (globalThis.__betweenLinesV1) return;
  globalThis.__betweenLinesV1 = true;
  const marker = 'data-between-lines-v1';
  const ignore = [
    'script','noscript','style','template','iframe','svg','math','video','audio','canvas','object',
    'input','textarea','select','option','datalist','pre','code','kbd','samp','var','rt','rp',
    '[role="textbox"]','[role="searchbox"]','[contenteditable]:not([contenteditable="false"])',
    '[aria-hidden="true"]','[hidden]','[inert]','[translate="no"]','.notranslate','['+marker+']'
  ].join(',');
  const own = node => node.nodeType === 1 && node.hasAttribute(marker);
  const block = /^(block|flex|grid|list-item|flow-root|table.*|inline-(flex|grid|table))$/;
  const letter = /\p{L}/u;
  let current = null;

  // 遍历可见的排版块，把连续的行内文本合并。始终保留原节点及其点击事件。
  function collect(root, observe) {
    const runs = [];
    function visit(box, layout) {
      let raw = '', anchor = null;
      const flush = () => {
        const text = raw.replace(/\s+/gu,' ').trim();
        if (anchor && letter.test(text) && !/^(https?:\/\/|www\.)\S+$/i.test(text) &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(text)) {
          runs.push({ text, anchor, parent: box });
        }
        raw = '';
        anchor = null;
      };
      const separate = /flex|grid/.test(layout);
      function walk(element, base) {
        const collapsed = element.localName === 'details' && !element.open;
        const summary = collapsed && element.querySelector(':scope > summary');
        for (const node of element.childNodes) {
          if (collapsed && node !== summary) continue;
          if (node.nodeType === 3) {
            raw += node.data;
            if (node.data.trim()) anchor = base || node;
            continue;
          }
          if (node.nodeType !== 1 || own(node)) continue;
          if (node.localName === 'br' || node.localName === 'hr') { flush(); continue; }
          if (node.matches(ignore) || node.isContentEditable) { raw += ' '; continue; }
          const css = getComputedStyle(node);
          if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse' ||
              css.contentVisibility === 'hidden' || css.opacity === '0') continue;
          if (node.shadowRoot) {
            flush();
            observe(node.shadowRoot);
            visit(node.shadowRoot, css.display);
            // 插槽内容属于宿主节点，在 light DOM 内就近放置译文。
            if (node.childNodes.length) visit(node, css.display);
          } else if (block.test(css.display) || (separate && element === box) ||
              node.localName === 'button' || (node.childElementCount && node.querySelector('br,hr'))) {
            flush();
            visit(node, css.display);
          } else {
            walk(node, base || node);
          }
        }
      }
      walk(box, null);
      flush();
    }
    if (root && !root.matches(ignore) && !root.isContentEditable && !document.documentElement.matches(ignore)) {
      const css = getComputedStyle(root);
      if (css.visibility === 'visible' && css.display !== 'none' && css.opacity !== '0') visit(root, css.display);
    }
    return runs;
  }

  function needsTranslation(s, to, from) {
    if ((from === 'zh' && to === 'zh-Hant') || (from === 'zh-Hant' && to === 'zh')) return true;
    if (from === 'en' && !/[A-Za-z]/.test(s)) return false;
    if (to === 'zh' || to === 'zh-Hant') {
      const other = s.replace(/[\p{Script=Han}\p{N}\p{P}\p{Z}\p{S}]/gu, '');
      if (!letter.test(other)) return false;
      if (/\p{Script=Han}/u.test(s) && !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(s) &&
          !/[a-z]{5,}/i.test(s) && (s.match(/\p{Script=Han}/gu) || []).length > other.length) return false;
    }
    return true;
  }

  function chunks(text) {
    const result = [];
    // 控制本机模型的单次输入长度，优先按句末或词间空格分段。
    while (text.length > 950) {
      const head = text.slice(0, 950);
      let end = 0;
      for (const point of head.matchAll(/[。！？]|[.?!]\s/g)) end = point.index + 1;
      if (end < 420) end = head.lastIndexOf(' ');
      if (end < 420) end = 950;
      if (/[\uD800-\uDBFF]/.test(text[end-1])) end--;
      result.push(text.slice(0, end).trim());
      text = text.slice(end).trimStart();
    }
    if (text) result.push(text);
    return result;
  }

  // 译文位于独立的 Shadow DOM 内，页面脚本读取父元素 textContent 时仍然得到原文。
  function render(record, translation, to) {
    const { anchor, parent, text } = record;
    if (!translation || translation.trim() === text || !anchor.isConnected || anchor.parentNode !== parent) return;
    const line = document.createElement('span');
    line.setAttribute(marker, '');
    line.setAttribute('translate','no');
    line.setAttribute('lang',to);
    line.setAttribute('dir','auto');
    line.style.cssText = [
      'all:initial','display:block','box-sizing:border-box','color:inherit','text-align:inherit',
      'font-family:system-ui,"Microsoft YaHei",sans-serif','font-size:clamp(13px,0.93em,32px)','font-weight:400','font-style:normal',
      'line-height:1.62','white-space:normal','overflow-wrap:anywhere','letter-spacing:normal',
      'margin-block:0.25em 0.12em','padding-inline-start:0.62em','border-inline-start:2px solid #ec8b4d',
      'user-select:text','text-transform:none','cursor:text','opacity:0.95','max-width:100%'
    ].map(v => v+' !important').join(';');
    const shadow = line.attachShadow({mode:'open'});
    shadow.textContent = translation;
    anchor.after(line);
    record.line = line;
  }

  function snapshot() {
    const job = current;
    if (!job) return { phase:'idle' };
    return {
      phase:job.phase, done:job.done, total:job.records.size, error:job.error,
      from:job.from, to:job.to, engine:job.engine, live:job.live
    };
  }

  function stop() {
    const job = current;
    current = null;
    if (!job) return;
    job.observer?.disconnect();
    clearTimeout(job.timer);
    job.controller.abort();
    job.session?.destroy();
    chrome.runtime.sendMessage({kind:'lines:cancel',run:job.run}).catch(()=>{});
    for (const rec of job.records.values()) rec.line?.remove();
    job.records.clear();
    job.cache.clear();
  }

  function observe(job) {
    const schedule = () => {
      if (job.timer || current !== job || job.phase === 'error') return;
      job.timer = setTimeout(() => {
        job.timer = null;
        if (current === job) scan(job);
      }, 440);
    };
    job.observer = new MutationObserver(changes => {
      for (const change of changes) {
        if (own(change.target)) continue;
        if (change.type === 'childList' &&
            [...change.addedNodes,...change.removedNodes].every(own)) continue;
        if (change.type === 'attributes' && change.attributeName === 'class' &&
            !change.target.matches('.notranslate') && !(change.oldValue || '').includes('notranslate') &&
            !change.target.textContent.trim()) continue;
        schedule();
        break;
      }
    });
    job.watch = node => {
      if (!job.live || job.roots.has(node)) return;
      job.roots.add(node);
      job.observer.observe(node, {subtree:true, childList:true, characterData:true, attributes:true,
        attributeOldValue:true, attributeFilter:['hidden','open','aria-hidden','translate','contenteditable','class','style']});
    };
    job.watch(document.documentElement);
  }

  async function requestTranslation(job, texts) {
    const { engine, from, to, run, controller } = job;
    const signal = controller.signal;
    if (engine === 'local' && !job.fallback && globalThis.Translator) {
      if (!job.session) {
        const pair = {sourceLanguage:from, targetLanguage:to};
        try {
          if (await Translator.availability(pair) === 'available') {
            job.session = await Translator.create({...pair, signal});
          } else job.fallback = true;
        } catch {
          signal.throwIfAborted();
          job.fallback = true;
        }
      }
      if (job.session) {
        const out = [];
        for (const text of texts) {
          signal.throwIfAborted();
          try {
            out.push(await job.session.translate(text, { signal }));
          } catch {
            signal.throwIfAborted();
            throw Error('本机模型翻译失败，请检查语言选择后重试。');
          }
        }
        return out;
      }
    }
    signal.throwIfAborted();
    const reply = await chrome.runtime.sendMessage({kind:'lines:translate', run, engine, from, to, texts});
    if (!reply?.values) throw Error(reply?.error || '无法连接翻译服务，请刷新网页后重试。');
    return reply.values;
  }

  async function translateBatch(job, texts) {
    let values;
    try {
      values = await requestTranslation(job, texts);
    } catch (err) {
      job.controller.signal.throwIfAborted();
      if (job.engine !== 'local' || !job.allowOffline || job.from !== 'en' || job.to !== 'zh') throw err;
      job.session?.destroy();
      job.session = null;
      job.engine = 'offline';
      values = await requestTranslation(job,texts);
    }
    if (job.engine !== 'offline') return values;
    return values.map(s=>s.replace(/(\p{Script=Han}),\s*(?=\p{Script=Han})/gu,'$1，')
      .replace(/([。！？])\s+(?=\p{Script=Han})/gu,'$1'));
  }

  async function process(job) {
    if (job.busy) return;
    job.busy = true;
    try {
      while (current === job) {
        const batch = new Set();
        let size = 0;
        const count = job.engine === 'azure' ? 40 : 8;
        for (const rec of job.records.values()) {
          if (rec.done) continue;
          for (const piece of rec.parts) {
            if (job.cache.has(piece) || batch.has(piece)) continue;
            if (batch.size >= count || size + piece.length > 9000) break;
            batch.add(piece);
            size += piece.length;
          }
          if (batch.size >= count || size > 8000) break;
        }
        if (batch.size) {
          job.phase = 'working';
          const texts = [...batch];
          const values = await translateBatch(job, texts);
          if (current !== job) return;
          texts.forEach((s,i) => job.cache.set(s, values[i]));
        }
        for (const rec of job.records.values()) {
          if (rec.done || !rec.parts.every(piece => job.cache.has(piece))) continue;
          const translated = rec.parts.map(piece => job.cache.get(piece).trim()).join(/^zh|^ja/.test(job.to)?'':' ');
          render(rec, translated, job.to);
          rec.done = true;
          job.done++;
        }
        if (!batch.size || job.done === job.records.size) break;
        await new Promise(resolve=>setTimeout(resolve, 8));
      }
      job.phase = 'done';
      if (!job.live) {
        job.session?.destroy();
        job.session = null;
        job.cache.clear();
      }
    } catch (e) {
      if (current !== job) return;
      job.phase = 'error';
      job.error = /[\u4e00-\u9fa5]/.test(e.message) ? e.message : '扩展连接中断，请刷新网页后重试。';
      job.observer.disconnect();
      clearTimeout(job.timer);
    } finally {
      job.busy = false;
    }
  }

  function scan(job) {
    const found = new Map();
    let completed = 0;
    for (const run of collect(document.body, job.watch)) {
      if (!needsTranslation(run.text,job.to,job.from)) continue;
      const old = job.records.get(run.anchor);
      if (old?.text === run.text && old.parent === run.parent &&
          (!old.line || old.line.isConnected && old.line.previousSibling === run.anchor)) {
        found.set(run.anchor,old);
        if (old.done) completed++;
      } else {
        found.set(run.anchor,{...run, parts:chunks(run.text), done:false});
      }
    }
    for (const [key,rec] of job.records) if (found.get(key) !== rec) rec.line?.remove();
    job.records = found;
    job.done = completed;
    process(job);
  }

  function begin(options) {
    stop();
    const job = current = {
      ...options, phase:'working', done:0, records:new Map(), cache:new Map(),
      roots:new WeakSet(), controller:new AbortController(), run:crypto.randomUUID?.() || String(Date.now())
    };
    observe(job);
    scan(job);
    return snapshot();
  }

  chrome.runtime.onMessage.addListener((msg, sender, send) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html') || !msg) return;
    if (msg.kind === 'lines:status') send(snapshot());
    if (msg.kind === 'lines:start') send(begin(msg.options));
    if (msg.kind === 'lines:stop') { stop(); send(snapshot()); }
  });
})();

