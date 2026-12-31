'use strict';
// 仅在首次离线翻译时启动模型。共用一个工作线程，任务结束后释放内存。
const pair = { from:'en', to:'zh' };
const pending = new Map();
let worker, ready, serial = 0, users = 0, timer;
function closeWorker() {
  worker?.terminate();
  worker = ready = null;
  for (const {reject} of pending.values()) reject(Error('模型已退出'));
  pending.clear();
}
function invoke(name, args, transfer=[]) {
  return new Promise((resolve,reject)=>{
    const id = ++serial;
    pending.set(id, {resolve,reject});
    worker.postMessage({id,name,args}, transfer);
  });
}
async function initialize() {
  worker = new Worker('bergamot/worker/translator-worker.js');
  worker.onerror = () => closeWorker();
  worker.onmessage = ({data:{id,result,error}}) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(Error(error.message));
    else request.resolve(result);
  };
  await invoke('initialize',[{}]);
  const buffers = await Promise.all([
    'model.enzh.intgemm.alphas.bin','lex.50.50.enzh.s2t.bin','srcvocab.enzh.spm','trgvocab.enzh.spm'
  ].map(async path => {
    const response = await fetch('models/'+path);
    if (!response.ok) throw Error('模型文件不完整');
    return response.arrayBuffer();
  }));
  const [model,shortlist,...vocabs] = buffers;
  await invoke('loadTranslationModel',[pair,{model,shortlist,vocabs}],buffers);
}
async function run(texts) {
  clearTimeout(timer);
  users++;
  try {
    ready ??= initialize();
    await ready;
    const results = await invoke('translate',[{models:[pair],
      texts:texts.map(text=>({text, html:false, qualityScores:false}))}]);
    return results.map(result=>result.target.text);
  } finally {
    if (!--users) timer = setTimeout(()=>{closeWorker();window.close();}, 50000);
  }
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if (msg?.kind !== 'lines:offline' || sender.id !== chrome.runtime.id || sender.tab) return;
  run(msg.texts).then(values=>respond({values}),error=>{
    console.error('本机翻译组件出错',error.name,error.message);
    closeWorker();
    respond({error:'离线模型加载或翻译失败，请检查扩展文件是否完整。'});
  });
  return true;
});
