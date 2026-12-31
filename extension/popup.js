'use strict';
const $ = id => document.getElementById(id);
const languages = {
  zh:'简体中文', 'zh-Hant':'繁体中文', en:'英语', ja:'日语', ko:'韩语', fr:'法语', de:'德语',
  es:'西班牙语', ru:'俄语', it:'意大利语', pt:'葡萄牙语', nl:'荷兰语', ar:'阿拉伯语', vi:'越南语',
  th:'泰语', id:'印尼语', tr:'土耳其语', uk:'乌克兰语', pl:'波兰语', hi:'印地语', sv:'瑞典语'
};
const permission = {origins:['https://api.cognitive.microsofttranslator.com/*']};
const data = chrome.storage.local;
const engines = {auto:'本机自动选择',local:'浏览器本机翻译', azure:'Azure 云端翻译', offline:'离线英译中'};
if (navigator.userAgent.includes('Edg/')) engines.local = 'Microsoft Edge 本机翻译';
let config, tab, docId, detected, busy = false, timer, downloading;
const defaults = {engine:'auto',from:'auto',to:'zh',live:true,azureRegion:''};
const ask = (kind, extra={}) => chrome.tabs.sendMessage(tab.id,{kind:'lines:'+kind,...extra},
  docId ? {documentId:docId} : {frameId:0});

function info(message, error=false) {
  $('info').textContent = message;
  $('info').classList.toggle('error', error);
}
function hint(message, error=false) {
  $('saved').textContent = message;
  $('saved').classList.toggle('error', error);
}
function progress(n) {
  $('progress').hidden = n === null;
  if (Number.isFinite(n)) $('progress').value = n;
  else $('progress').removeAttribute('value');
}
function lock(on) {
  for (const id of ['from','to','swap','settings','configure']) $(id).disabled = on;
}
function controls(text, reset=false) {
  $('translate').hidden = !text;
  $('translate').textContent = text;
  $('translate').disabled = false;
  $('restore').hidden = !reset;
}
function errorMessage(e) {
  return /[\u4e00-\u9fa5]/.test(e.message) ? e.message : '页面已切换或不允许扩展运行，请重新打开扩展。';
}
function normalize(lang) {
  if (/^zh-(tw|hant|hk|mo)/i.test(lang)) return 'zh-Hant';
  const code = (lang || '').toLowerCase().split('-')[0];
  return Object.hasOwn(languages,code) ? code : null;
}
function source() {
  if ($('from').value !== 'auto') return $('from').value;
  if (config.engine === 'azure') return 'auto';
  if (detected && detected !== $('to').value) return detected;
  return $('to').value === 'en' ? 'zh' : 'en';
}
function idle() {
  clearTimeout(timer);
  busy = false;
  lock(false);
  controls('翻译整页');
  progress(null);
  $('restore').textContent = '恢复原文';
  $('engineName').textContent = engines[config.engine]+(config.engine === 'azure'?'':' · 免费');
  $('sample').hidden = $('to').value !== 'zh' || source() !== 'en' && source() !== 'auto';
  if (config.engine === 'azure') info(!config.azureKey ? '此会话未配置密钥。请在设置中重新填写，或改用本机翻译。' : config.live ? '点击翻译后，本页文字及后续新增内容会发送到微软 Azure。' : '点击翻译后，本页待译文字会发送到微软 Azure。');
  else if (config.engine === 'auto' && source()==='en' && $('to').value==='zh') info('优先使用本机已有的语言包。未下载时使用内置英译中模型，免密钥、可离线。');
  else if (config.engine === 'offline') info('使用随扩展附带的英译中模型，无需联网。');
  else info('译文将显示在每段原文下方。首次使用可能需要下载语言包。');
}
async function refresh(status) {
  try {
    const s = status || await ask('status');
    if (s.phase === 'idle') return idle();
    clearTimeout(timer);
    busy = s.phase === 'working';
    lock(true);
    $('from').value = s.from;
    $('to').value = s.to;
    $('engineName').textContent = engines[s.engine];
    $('sample').hidden = true;
    controls('',true);
    $('restore').textContent = busy ? '停止并恢复原文' : '恢复原文';
    progress(busy && s.total ? s.done * 100 / s.total : null);
    if (busy) {
      info('正在翻译，已处理 '+s.done+' / '+s.total+' 段。关闭面板后会继续。');
      timer = setTimeout(()=>refresh(), 400);
    } else if (s.phase === 'error') {
      info(s.error,true);
      lock(false);
      controls('重试',true);
    } else {
      info((s.total ? '已处理 '+s.done+' 段。' : '未找到需要翻译的可见文本。')+
        (s.live ? '新增内容会自动翻译。' : ''));
      if (s.live) timer = setTimeout(()=>refresh(), 1200);
    }
  } catch(e) {
    lock(false);
    info(errorMessage(e),true);
    controls('');
  }
}
async function prepare(from,to) {
  const pair = {sourceLanguage:from, targetLanguage:to};
  if (!globalThis.Translator) throw Error('此浏览器没有本机翻译接口。请更新 Edge 或更换引擎。');
  let state;
  try { state = await Translator.availability(pair); } catch {}
  if (!state || state === 'unavailable') throw Error('本机暂不支持该语言组合，请换用其他语言或引擎。');
  if (state === 'available') return;
  const ctrl = downloading = new AbortController();
  const timeout = setTimeout(()=>ctrl.abort('timeout'), 180000);
  info('正在准备本机语言包，请保持面板打开。');
  controls('',true);
  $('restore').textContent = '取消';
  progress();
  try {
    const session = await Translator.create({...pair,signal:ctrl.signal,monitor(m){
      m.addEventListener('downloadprogress',event=>{
        if (ctrl.signal.aborted) return;
        const percent = Math.round(event.loaded / (event.total || 1) * 100);
        progress(percent);
        info('正在下载语言包 '+percent+'%，请保持面板打开。');
      });
    }});
    session.destroy();
  } catch {
    if (ctrl.signal.reason === 'cancel') throw Error('已取消下载。');
    throw Error('语言包未能下载。请检查网络，重启 Edge 后重试，或切换翻译引擎。');
  } finally {
    clearTimeout(timeout);
    downloading = null;
  }
}
async function start() {
  if (busy) return;
  const from = source(), to = $('to').value;
  let engine = config.engine;
  if (from === to) return info('请选择两种不同的语言。',true);
  if (engine === 'offline' && (from !== 'en' || to !== 'zh')) return info('内置离线包仅支持英语译为简体中文。',true);
  busy = true;
  lock(true);
  controls('');
  info('正在准备翻译…');
  try {
    if (engine === 'auto') {
      engine = 'local';
      if (from === 'en' && to === 'zh') {
        let state;
        try { state = await globalThis.Translator?.availability({sourceLanguage:from,targetLanguage:to}); } catch {}
        if (state !== 'available') engine = 'offline';
      }
    }
    if (engine === 'local') await prepare(from,to);
    if (engine === 'azure' && (!config.azureKey || !await chrome.permissions.contains(permission))) {
      throw Error('请打开设置，填写密钥并授权访问 Azure 翻译。');
    }
    const state = await ask('start',{options:{engine,from,to,live:config.live,allowOffline:config.engine==='auto'}});
    await refresh(state);
  } catch(e) {
    idle();
    info(errorMessage(e),true);
  }
}
function setLanguages() {
  $('from').value = config.from;
  $('to').value = config.to;
}
function updateLanguages() {
  config.from = $('from').value;
  config.to = $('to').value;
  data.set({from:config.from,to:config.to});
  idle();
}
function fields() {
  const engine = $('engine').value;
  $('azureFields').hidden = engine !== 'azure';
  $('localNote').hidden = engine === 'azure';
  $('localNote').textContent = engine === 'auto' ? '优先使用浏览器已有的语言包。英译中语言包缺失时使用内置的 Mozilla 模型，其他语种由浏览器下载。' :
    engine === 'offline' ? '随扩展附带的 Mozilla 英译中模型。无需联网或密钥。' :
    '在 Edge 中使用微软本机模型，无需密钥。首次使用需联网下载相应语言包，之后可离线翻译。';
}
function settings(open) {
  $('reader').hidden = open;
  $('prefs').hidden = !open;
  $('settings').setAttribute('aria-expanded',String(open));
  document.querySelector('h1').textContent = open ? '翻译设置' : '行间译';
  if (!open) return;
  $('engine').value = config.engine;
  $('live').checked = config.live;
  $('azureKey').value = config.azureKey;
  $('azureRegion').value = config.azureRegion;
  $('consent').checked = !!config.azureKey && config.engine === 'azure';
  $('forget').hidden = !config.azureKey && config.engine !== 'azure';
  hint('');
  fields();
}
async function save(event) {
  event.preventDefault();
  const engine = $('engine').value;
  const azureKey = $('azureKey').value.trim();
  const azureRegion = $('azureRegion').value.trim().toLowerCase();
  try {
    if (engine === 'azure') {
      if (!/^[\x21-\x7e]+$/.test(azureKey)) return hint('请填写有效的 Azure Translator 密钥。',true);
      if (azureRegion && !/^[a-z0-9-]+$/.test(azureRegion)) return hint('区域代码格式不正确。',true);
      if (!$('consent').checked) return hint('启用前请阅读并同意数据发送说明。',true);
      if (!await chrome.permissions.request(permission)) return hint('未授权访问 Azure，未更改翻译引擎。',true);
      await chrome.storage.session.set({azureKey});
      Object.assign(config,{azureKey,azureRegion});
    } else if (config.engine === 'azure' || config.azureKey) {
      await chrome.storage.session.remove('azureKey');
      await chrome.permissions.remove(permission);
      config.azureKey = config.azureRegion = '';
    }
    if (engine === 'offline') Object.assign(config,{from:'en',to:'zh'});
    Object.assign(config,{engine,live:$('live').checked});
    await data.set({engine, from:config.from, to:config.to, live:config.live, azureRegion:config.azureRegion});
    $('azureKey').value = '';
    setLanguages();
    settings(false);
    if (docId) idle();
  } catch(e) {hint('设置未能保存，请检查浏览器权限。',true);}
}
async function init() {
  await data.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  await data.remove('azureKey');
  config = await data.get(defaults);
  config.azureKey = (await chrome.storage.session.get('azureKey')).azureKey || '';
  $('engine').querySelector('[value="local"]').textContent = engines.local;
  $('from').add(new Option('自动识别','auto'));
  for (const [key,name] of Object.entries(languages)) {
    $('from').add(new Option(name,key));
    $('to').add(new Option(name,key));
  }
  setLanguages();
  $('settings').onclick = ()=>settings($('prefs').hidden);
  $('configure').onclick = ()=>settings(true);
  $('engine').onchange = fields;
  $('prefs').onsubmit = save;
  $('forget').onclick = async()=>{
    await chrome.storage.session.remove('azureKey');
    await data.remove(['azureKey','azureRegion']);
    config.azureKey = config.azureRegion = '';
    if (config.engine === 'azure') config.engine = 'auto';
    await data.set({engine:config.engine});
    await chrome.permissions.remove(permission);
    settings(true);
    hint('已删除密钥并撤销云端访问权限。');
  };
  $('from').onchange = $('to').onchange = updateLanguages;
  $('swap').onclick = ()=>{
    const lang = source();
    $('from').value = $('to').value;
    $('to').value = lang === 'auto' ? detected || 'en' : lang;
    updateLanguages();
  };
  $('translate').onclick = start;
  $('restore').onclick = async()=>{
    if (downloading) {downloading.abort('cancel');return;}
    clearTimeout(timer);
    try {await ask('stop');setLanguages();idle();} catch(e){info(errorMessage(e),true);}
  };
  try {
    [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    const target = {tabId:tab.id};
    const [context] = await chrome.scripting.executeScript({target,func:()=>({
      lang:document.documentElement.lang, pdf:document.contentType==='application/pdf'
    })});
    if (context.result.pdf) throw Error();
    docId = context.documentId;
    await chrome.scripting.executeScript({target:{...target,documentIds:[docId]},files:['content.js']});
    detected = normalize(context.result.lang);
    if (!detected) {
      try {
        const lang = await Promise.race([chrome.tabs.detectLanguage(tab.id),
          new Promise(resolve=>setTimeout(()=>resolve(null),500))]);
        detected = normalize(lang) || detected;
      } catch {}
    }
    if (detected && config.engine !== 'azure') $('from').options[0].textContent = '自动 · '+languages[detected];
    await refresh();
  } catch {
    docId = null;
    lock(true);
    $('settings').disabled = $('configure').disabled = false;
    $('sample').hidden = true;
    controls('');
    $('engineName').textContent = engines[config.engine];
    info('请在普通网页中打开扩展。浏览器内部页、扩展商店和内置 PDF 阅读器无法注入译文。');
  }
}
init().catch(e=>info(errorMessage(e),true));

