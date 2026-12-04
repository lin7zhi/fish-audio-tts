// Fish Audio TTS - SillyTavern Extension v1.3.0
// 角色回复自动调用 Fish Audio 合成语音并播放
// v1.3.0: 思维链不读 — 合成前整块删除 <think> 等推理/隐藏块，只剩思维链时跳过不合成
// v1.2.0: 状态反馈 — 设置面板状态区 / toastr / 右下角浮动条 / 消息旁喇叭图标 / 新消息打断旧音频
const extensionName = 'fish-audio-tts';
const extensionFolderPath = `scripts/extensions/third-party/${extensionName}`;
const API_URL = 'https://api.fish.audio/v1/tts';

const defaultSettings = {
  apiKey: '',
  model: 's3-pro-free',
  referenceId: '',
  format: 'mp3',
  speed: 1.0,
  autoplay: true,
  onlyCharacter: true,
  autoEmotion: true,
  customStripTags: '',
};

let currentAudio = null;
let currentObjectUrl = null;
let lastBlob = null;
let lastText = '';
let isPlayingQueue = false;
let stopRequested = false;
const spokenKeys = new Set();
// ---- v1.2.0 状态反馈 ----
let speakSeq = 0;
let currentAbort = null;
let currentMessageId = null;
let currentRawText = '';
let floatHideTimer = null;
const STATUS_LABELS = { idle: '空闲', generating: '正在生成语音…', playing: '播放中', error: '生成失败', done: '已完成', skipped: '已跳过：只有思维链，无正文可读' };
let currentStatus = { status: 'idle', label: '空闲', preview: '', time: '', error: '', messageId: null };
const messageState = new Map(); // messageId -> {state, rawText, blob, text}
function fmtTime(d){ try{ return new Date(d||Date.now()).toLocaleString(); }catch(_){ return ''; } }
function preview30(t){ const s=String(t||'').replace(/\s+/g,' ').trim(); return s.length>30? s.slice(0,30)+'…' : s; }
function toast(kind, msg, title='Fish Audio TTS'){
  try{
    if (typeof toastr==='undefined') return;
    const opts={timeOut: kind==='error'?6000:2500, extendedTimeOut:1000, closeButton:true};
    if(kind==='error') toastr.error(msg,title,opts);
    else if(kind==='success') toastr.success(msg,title,opts);
    else if(kind==='warning') toastr.warning(msg,title,opts);
    else toastr.info(msg,title,opts);
  }catch(_){}
}
function ensureFloatBar(){
  let el=document.querySelector('#fish-tts-float');
  if(el) return el;
  el=document.createElement('div'); el.id='fish-tts-float'; el.title='点击关闭';
  el.innerHTML='<span class="fish-tts-float-icon"></span><span class="fish-tts-float-text"></span><span class="fish-tts-float-close">×</span>';
  el.addEventListener('click',()=>{ el.classList.remove('fish-tts-float-show'); console.log('[Fish Audio TTS] 浮动状态条已关闭', currentStatus); });
  document.body.appendChild(el); return el;
}
function renderFloatBar(){
  const el=ensureFloatBar(); if(!el) return;
  const icon=el.querySelector('.fish-tts-float-icon'); const txt=el.querySelector('.fish-tts-float-text');
  el.classList.remove('fish-tts-float-error','fish-tts-float-playing');
  if(currentStatus.status==='generating'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='<span class="fish-tts-spinner"></span>'; txt.textContent='正在生成语音…'; }
  else if(currentStatus.status==='playing'){ el.classList.add('fish-tts-float-show','fish-tts-float-playing'); icon.innerHTML='🔊'; txt.textContent='播放中'; }
  else if(currentStatus.status==='error'){ el.classList.add('fish-tts-float-show','fish-tts-float-error'); icon.innerHTML='⚠'; txt.textContent='生成失败：'+(currentStatus.error||'未知错误'); }
  else if(currentStatus.status==='done'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='✓'; txt.textContent='已完成'; clearTimeout(floatHideTimer); floatHideTimer=setTimeout(()=>el.classList.remove('fish-tts-float-show'),3000); }
  else if(currentStatus.status==='skipped'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='⊘'; txt.textContent='已跳过：只有思维链，无正文可读'; clearTimeout(floatHideTimer); floatHideTimer=setTimeout(()=>el.classList.remove('fish-tts-float-show'),3000); }
  else { el.classList.remove('fish-tts-float-show'); }
}
function findMessageEl(messageId){
  if(messageId==null) return null;
  return document.querySelector(`.mes[mesid="${messageId}"]`) || document.querySelector(`[mesid="${messageId}"]`);
}
function ensureMsgIcon(messageId, retry=0){
  if(messageId==null) return null;
  let btn=document.querySelector(`.fish-tts-msg-btn[data-mesid="${messageId}"]`);
  if(btn) return btn;
  const mes=findMessageEl(messageId);
  if(!mes){ if(retry<5) setTimeout(()=>ensureMsgIcon(messageId,retry+1),300*(retry+1)); return null; }
  btn=document.createElement('button'); btn.type='button'; btn.className='fish-tts-msg-btn'; btn.dataset.mesid=String(messageId); btn.dataset.state='idle'; btn.title='Fish Audio TTS：点击重播，失败时点击重试'; btn.innerHTML='🔊';
  btn.addEventListener('click',(ev)=>{ ev.preventDefault(); ev.stopPropagation(); onMsgIconClick(messageId); });
  const host=mes.querySelector('.extraMesButtons')||mes.querySelector('.mes_buttons')||mes.querySelector('.mes_block')||mes;
  host.appendChild(btn); return btn;
}
function setMsgIconState(messageId, state){
  if(messageId==null) return;
  const prev=messageState.get(messageId)||{}; messageState.set(messageId,{...prev,state});
  const btn=ensureMsgIcon(messageId); if(!btn) return;
  btn.dataset.state=state;
  if(state==='generating') btn.innerHTML='<span class="fish-tts-msg-spinner"></span>';
  else if(state==='playing') btn.innerHTML='🔊';
  else if(state==='error') btn.innerHTML='!';
  else if(state==='skipped') btn.innerHTML='⊘';
  else btn.innerHTML='🔊';
  btn.title= state==='error' ? '生成失败，点击重试' : state==='generating' ? '正在生成语音，点击停止' : state==='skipped' ? '已跳过：只有思维链，无正文可读' : '点击重播';
}
async function onMsgIconClick(messageId){
  const rec=messageState.get(messageId);
  const st=rec?rec.state:'';
  if(st==='generating'||st==='playing'){ cancelCurrent('用户点击消息图标停止'); return; }
  if(rec && rec.blob && st!=='error'){ try{ stopRequested=false; await playBlob(rec.blob, speakSeq); }catch(e){ updateStatus('error',{error:e.message||String(e),messageId}); } return; }
  const raw= (rec&&rec.rawText) || '';
  if(raw) speak(raw, messageId);
  else {
    try{ const ctx=SillyTavern.getContext(); const m=ctx.chat && ctx.chat[messageId]; if(m&&m.mes) speak(m.mes, messageId); }catch(_){}
  }
}
function updateStatus(status, opts={}){
  const label=STATUS_LABELS[status]||status;
  const preview= opts.preview!==undefined? opts.preview : (opts.text? preview30(opts.text): currentStatus.preview);
  const time= fmtTime();
  const error= status==='error'? (opts.error||'') : (opts.error!==undefined? opts.error: (status==='generating'||status==='playing'? '' : currentStatus.error));
  currentStatus={status,label,preview,time,error: status==='error'?error:'',messageId: opts.messageId!==undefined?opts.messageId:currentStatus.messageId};
  // 控制台
  const logMsg=`[Fish Audio TTS] 状态: ${label} | 消息: ${preview||'—'} | 时间: ${time}`+(currentStatus.error?` | 失败原因: ${currentStatus.error}`:'');
  if(status==='error') console.error(logMsg); else console.log(logMsg);
  // 设置面板
  try{
    const badge=document.querySelector('#fish_tts_state_badge');
    if(badge){ badge.textContent=label; badge.className='fish-tts-badge fish-tts-badge-'+status; }
    const stEl=document.querySelector('#fish_tts_status');
    if(stEl){ stEl.textContent= status==='error'? ('生成失败：'+currentStatus.error) : label; stEl.className='fish-tts-status '+(status==='error'?'error':status==='done'?'ok':''); }
    const lt=document.querySelector('#fish_tts_last_text'); if(lt) lt.textContent= preview||'—';
    const tm=document.querySelector('#fish_tts_last_time'); if(tm) tm.textContent=time;
    const erRow=document.querySelector('#fish_tts_last_error_row'); const er=document.querySelector('#fish_tts_last_error');
    if(erRow&&er){ if(status==='error'&&currentStatus.error){ er.textContent=currentStatus.error; erRow.style.display='flex'; } else { erRow.style.display='none'; er.textContent=''; } }
  }catch(e){ console.warn('[Fish Audio TTS] 更新设置面板状态失败',e); }
  renderFloatBar();
  if(opts.messageId!==undefined && opts.messageId!==null){
    if(status==='generating') setMsgIconState(opts.messageId,'generating');
    else if(status==='playing') setMsgIconState(opts.messageId,'playing');
    else if(status==='error') setMsgIconState(opts.messageId,'error');
    else if(status==='done') setMsgIconState(opts.messageId,'done');
    else if(status==='skipped') setMsgIconState(opts.messageId,'skipped');
  }
}
function cancelCurrent(reason){
  speakSeq++; stopRequested=true;
  try{ if(currentAbort) currentAbort.abort(); }catch(_){}
  currentAbort=null; stopAudio(false);
  console.log('[Fish Audio TTS] 已打断上一条', reason||'');
}


function getSettings() {
  const { extensionSettings } = SillyTavern.getContext();
  if (!extensionSettings[extensionName]) {
    extensionSettings[extensionName] = { ...defaultSettings };
  }
  for (const k of Object.keys(defaultSettings)) {
    if (extensionSettings[extensionName][k] === undefined) {
      extensionSettings[extensionName][k] = defaultSettings[k];
    }
  }
  return extensionSettings[extensionName];
}

function setStatus(msg, type = '') {
  // 兼容旧调用：同步写设置面板 + 控制台；正式状态走 updateStatus
  const el = document.querySelector('#fish_tts_status');
  if (el) { el.textContent = msg; el.className = 'fish-tts-status ' + type; }
  if (msg) console.log('[Fish Audio TTS]', msg);
}

// ---- 人设名替换：正文里独立的 user 换成当前人设名（name1）----
function getUserName() {
  try {
    const ctx = SillyTavern.getContext();
    return String((ctx && ctx.name1) || '').trim();
  } catch (_) { return ''; }
}
function replaceUserName(raw) {
  if (!raw) return '';
  const name1 = getUserName();
  let text = String(raw);
  if (!name1) return text;
  // 先处理行首说话人标签：user: / user： -> 人设名：
  text = text.replace(/^[ \t]*user\s*[:：]/gim, `${name1}：`);
  // 再处理正文中独立的 user（不区分大小写），\b 保证不动 username 这类词
  text = text.replace(/\buser\b/gi, name1);
  return text;
}

// ---- 情绪识别：动作 / 关键词 -> Fish 方括号标签 ----
// Fish 本身没有单独的情绪识别接口，情绪靠方括号标签和文本语义推断，
// 这里是插件把动作描写和关键词转成标签，再交给 Fish 合成。
const EMOTION_RULES = [
  { tag: 'laughing', keywords: ['哈哈', '轻笑', '大笑', '笑出声', 'chuckling', 'giggling', 'laughing', '笑'] },
  { tag: 'crying', keywords: ['哽咽', '哭泣', '抽泣', 'sobbing', 'crying', '哭'] },
  { tag: 'whispering', keywords: ['小声说', '悄悄说', '小声', '低声', '耳语', 'whispering'] },
  { tag: 'sighing', keywords: ['叹气', '叹息', 'sighing'] },
  { tag: 'angry', keywords: ['生气', '愤怒', '恼怒', 'angry', '怒'] },
  { tag: 'excited', keywords: ['兴奋', '激动', '开心', '高兴', 'excited'] },
];
// 整段无标签时的兜底判断顺序（按需求给定顺序）
const FALLBACK_RULES = [
  { tag: 'laughing', keywords: ['哈哈', '笑'] },
  { tag: 'crying', keywords: ['哭', '哽咽'] },
  { tag: 'whispering', keywords: ['小声', '低声'] },
  { tag: 'sighing', keywords: ['叹气'] },
  { tag: 'angry', keywords: ['生气', '怒'] },
  { tag: 'excited', keywords: ['兴奋', '开心'] },
];
function detectEmotionTag(text) {
  if (!text) return '';
  const lower = String(text).toLowerCase();
  for (const rule of EMOTION_RULES) {
    for (const kw of rule.keywords) {
      if (lower.includes(kw.trim().toLowerCase())) return rule.tag;
    }
  }
  return '';
}
function detectFallbackTag(text) {
  if (!text) return '';
  for (const rule of FALLBACK_RULES) {
    if (rule.keywords.some(kw => String(text).includes(kw))) return rule.tag;
  }
  return '';
}

// ---- 思维链 / 隐藏块整块删除（v1.3.0，必须在任何标签清理之前做）----
// 为什么不能只删标签：旧做法用 /<[^>]+>/ 只删掉 <think> 这个标签本身，
// 里面的思维链文字会留下来被读出来。这一步改成连标签带内容整块删掉。
const BUILTIN_STRIP_TAGS = [
  'think', 'thinking', 'reasoning', 'thought', 'chain_of_thought',
  'tool_call', 'function_call', 'details', 'summary',
];
function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function getCustomStripTokens() {
  try {
    const custom = getSettings().customStripTags || '';
    return String(custom).split(/[,，、;；\s]+/)
      .map(t => t.trim().replace(/^<\/?/, '').replace(/\/?>$/, '').replace(/^\/+|\/+$/g, '').trim())
      .filter(Boolean);
  } catch (_) { return []; }
}
function getStripTags() {
  const tags = [...BUILTIN_STRIP_TAGS];
  for (const t of getCustomStripTokens()) {
    const name = t.toLowerCase();
    if (/^[a-z0-9_-]+$/i.test(name) && !tags.includes(name)) tags.push(name);
  }
  // 长的先处理，避免 thought 先吃掉 chain_of_thought、think 先吃掉 thinking
  tags.sort((a, b) => b.length - a.length);
  return tags;
}
function stripHiddenBlocks(raw) {
  let text = String(raw || '');
  const tags = getStripTags();
  // 1. 闭合块：<tag ...> ... </tag> 整块删掉（不区分大小写、跨行）
  for (const tag of tags) {
    const esc = escapeRegExp(tag);
    text = text.replace(new RegExp(`<${esc}\\b[^>]*>[\\s\\S]*?<\\/${esc}\\s*>`, 'gi'), '\n');
  }
  // 2. 未闭合的残留开头：<think> / <thinking> / <reasoning> 等
  //    从开头标签删到段落结束（空行处）或全文结束，后面的正文保留
  for (const tag of tags) {
    const esc = escapeRegExp(tag);
    text = text.replace(new RegExp(`<${esc}\\b[^>]*>[\\s\\S]*?(?=(?:\\r?\\n)[ \\t]*(?:\\r?\\n)|$)`, 'gi'), '\n');
    // 3. 落单的开 / 闭标签本身也清掉
    text = text.replace(new RegExp(`<\\/?${esc}\\b[^>]*>`, 'gi'), ' ');
  }
  // 4. 自定义的段落标记：例如加了「思考」，则以「思考：」开头的那一段整段删到空行处
  for (const token of getCustomStripTokens()) {
    if (/^[a-z0-9_-]+$/i.test(token)) continue; // 纯标签名已在上面按标签处理
    const esc = escapeRegExp(token);
    text = text.replace(new RegExp(`(^|\\n)[ \\t]*${esc}[ \\t]*[:：][\\s\\S]*?(?=(?:\\r?\\n)[ \\t]*(?:\\r?\\n)|$)`, 'g'), '$1');
  }
  // 5. 清理删完留下的多余空行
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return text;
}

// ---- 文本清理：保留 Fish 情感标签，去掉 Markdown / 动作描写 ----
const FISH_TAGS = [
'excited','laughing','laughing out loud','whispering','break','angry','sad',
'happy','surprised','crying','sighing','sigh','shouting','soft','loud',
'calm','nervous','confident','embarrassed','proud','scared','bored',
'in a hurry','pause','long pause','chuckling','giggling','sobbing',
];
function cleanText(raw) {
if (!raw) return '';
let autoEmotion = true;
try { autoEmotion = getSettings().autoEmotion !== false; } catch (_) {}
let hasEmotionTag = false;
// 0. 最先整块去掉思维链 / 推理 / 工具调用等隐藏块，只留正文对话
//    必须排在 user 换名、Fish 标签保护和 HTML 标签清理之前
let text = replaceUserName(stripHiddenBlocks(String(raw)));
// 1. 保护 Fish 标签
const saved = [];
text = text.replace(/\[([a-zA-Z][a-zA-Z\s]{0,30})\]/g, (m, inner) => {
const key = inner.trim().toLowerCase();
if (FISH_TAGS.includes(key) || /^break(\s+\d+(\.\d+)?s?)?$/.test(key)) {
const idx = saved.length; saved.push(m); return `\uE000${idx}\uE001`;
}
return m;
});
// 2. 代码块 / 行内代码
text = text.replace(/```[\s\S]*?```/g, ' ');
text = text.replace(/`[^`]*`/g, ' ');
// 3. HTML 标签
text = text.replace(/<[^>]+>/g, ' ');
// 4. Markdown 图片/链接，只留文字
text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
text = text.replace(/^#{1,6}\s+/gm, '');
text = text.replace(/^\s*[-*+]\s+/gm, '');
text = text.replace(/^\s*>\s?/gm, '');
// 4b. 情绪识别：*动作* 和（动作）里的情绪词转成 Fish 标签，不要直接删掉
// 例如 *轻笑* / *哈哈* -> [laughing]，*叹气* -> [sighing]，*小声说* -> [whispering]
if (autoEmotion) {
  const convertAction = (inner) => {
    const tag = detectEmotionTag(inner);
    if (tag) { hasEmotionTag = true; return ` [${tag}] `; }
    return null;
  };
  text = text.replace(/\*([^*\n]{1,80})\*/g, (m, inner) => {
    const converted = convertAction(inner);
    return converted !== null ? converted : m;
  });
  text = text.replace(/（([^）]{1,80})）/g, (m, inner) => {
    const converted = convertAction(inner);
    return converted !== null ? converted : ' ';
  });
  text = text.replace(/\(([^)\n]{1,80})\)/g, (m, inner) => {
    const converted = convertAction(inner);
    return converted !== null ? converted : ' ';
  });
}
text = text.replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1');
// 5. *动作* / _动作_ 残余星号段（无情绪词的动作仍去掉）
text = text.replace(/\*[^*\n]{1,80}\*/g, ' ');
// 6. 括号动作：（……）、(……)，常见动作/心理描写（无情绪词时去掉）
text = text.replace(/（[^）]{1,80}）/g, ' ');
text = text.replace(/\([^)\n]{1,80}\)/g, ' ');
// 7. 恢复 Fish 标签
if (saved.length) hasEmotionTag = true;
text = text.replace(/\uE000(\d+)\uE001/g, (_, i) => saved[Number(i)] || '');
// 7b. 已转出的标签也算有标签
if (/\[ *(laughing|crying|whispering|sighing|angry|excited) *\]/i.test(text)) hasEmotionTag = true;
// 7c. 整段没有任何情绪标签时，按关键词自动判断一个贴在句首
if (autoEmotion && !hasEmotionTag) {
  const fallback = detectFallbackTag(text);
  if (fallback) text = `[${fallback}] ` + text.trimStart();
}
// 8. 多余空白
text = text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
return text;
}

function splitText(text, maxLen = 400) {
if (text.length <= maxLen) return [text];
const sentences = text.match(/[^。！？!?；;\n]+[。！？!?；;\n]?/g) || [text];
const chunks = []; let cur = '';
for (const s of sentences) {
if ((cur + s).length > maxLen && cur) { chunks.push(cur.trim()); cur = s;}
else cur += s;
}
if (cur.trim()) chunks.push(cur.trim());
return chunks.filter(Boolean);
}

// ---- Fish Audio 调用 ----
function errorMessage(status) {
  if (status === 401) return 'API Key 不对（401）：请检查设置里的 API Key 是否粘贴完整、没有多余空格。';
  if (status === 402) return '付费模型没额度（402）：s3-pro 需要充值 API 额度，请改用免费的 s3-pro-free。';
  if (status === 429) return '请求太频繁（429）：触发限流了，等一会儿再试。';
  if (status === 422) return '参数不对（422）：请检查音色 reference_id、格式和模型是否正确。';
  return `合成失败（HTTP ${status}），请稍后再试。`;
}

async function synthesize(text, signal) {
  const s = getSettings();
  if (!s.apiKey) throw new Error('还没填 API Key：请到扩展设置里填 Fish Audio 的 API Key。');
  const body = { text, format: s.format || 'mp3' };
  if (s.referenceId && s.referenceId.trim()) body.reference_id = s.referenceId.trim();
  if (s.speed && Number(s.speed) !== 1) {
    body.prosody = { speed: Number(s.speed) };
  }
  // 注意：s3-pro-free 不要带 latency 参数，这里全程不传 latency
  const res = await fetch(API_URL, {
    method: 'POST',
    signal,
    headers: {
      'Authorization': `Bearer ${s.apiKey.trim()}`,
      'Content-Type': 'application/json',
      'model': s.model || 's3-pro-free',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(errorMessage(res.status));
  return await res.blob();
}

function playBlob(blob, seq) {
  return new Promise((resolve, reject) => {
    stopAudio(false);
    lastBlob = blob;
    currentObjectUrl = URL.createObjectURL(blob);
    currentAudio = new Audio(currentObjectUrl);
    const s = getSettings();
    // prosody 已在请求里处理时可不再调速；保留 playbackRate 兜底
    if (!s.speed || Number(s.speed) === 1) currentAudio.playbackRate = 1;
    currentAudio.onended = () => resolve();
    currentAudio.onerror = () => reject(new Error('音频播放失败'));
    currentAudio.play().catch(reject);
  });
}

function stopAudio(clearQueue = true) {
  if (clearQueue) stopRequested = true;
  if (currentAudio) {
    try { currentAudio.pause(); } catch (_) {}
    currentAudio = null;
  }
  if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
}

async function speak(rawText, messageId = null) {
  const text = cleanText(rawText);
  if (!text) {
    // 去掉思维链后什么都不剩：不合成、不弹失败，只在状态区标为已跳过
    if (rawText && String(rawText).trim()) {
      if (messageId != null) {
        const prev = messageState.get(messageId) || {};
        messageState.set(messageId, { ...prev, state: 'skipped', rawText, text: '' });
      }
      updateStatus('skipped', { preview: '', messageId });
      setStatus('已跳过：只有思维链，无正文可读');
      console.log('[Fish Audio TTS] 已跳过：只有思维链，无正文可读');
    }
    return;
  }
  // 新消息先停掉上一条还在生成/播放的音频，状态切到新消息
  cancelCurrent('新消息开始合成');
  const mySeq = speakSeq;
  stopRequested = false; isPlayingQueue = true; lastText = text;
  currentMessageId = messageId; currentRawText = rawText;
  currentAbort = (typeof AbortController!=='undefined') ? new AbortController() : null;
  const recPrev = messageId!=null ? (messageState.get(messageId)||{}) : {};
  if (messageId!=null) messageState.set(messageId, {...recPrev, state:'generating', rawText, text, blob: recPrev.blob||null});
  updateStatus('generating', { text, preview: preview30(text), messageId });
  toast('info', '正在生成语音…');
  if (messageId!=null) ensureMsgIcon(messageId);
  try {
    const chunks = splitText(text);
    let lastPlayedBlob = null;
    for (let idx=0; idx<chunks.length; idx++) {
      const chunk = chunks[idx];
      if (stopRequested || mySeq !== speakSeq) { console.log('[Fish Audio TTS] 合成已被新消息打断，停止旧队列 seq=', mySeq); break; }
      updateStatus('generating', { text: chunk, preview: preview30(text), messageId });
      setStatus(`正在合成（${idx + 1}/${chunks.length}）…`);
      const blob = await synthesize(chunk, currentAbort ? currentAbort.signal : undefined);
      if (stopRequested || mySeq !== speakSeq) break;
      lastPlayedBlob = blob; lastBlob = blob;
      if (messageId!=null) { const r=messageState.get(messageId)||{}; messageState.set(messageId, {...r, blob, text, rawText}); }
      updateStatus('playing', { preview: preview30(text), messageId });
      toast('info', '播放中');
      setStatus('正在播放…');
      await playBlob(blob, mySeq);
      if (mySeq !== speakSeq) break;
    }
    if (!stopRequested && mySeq === speakSeq) {
      updateStatus('done', { preview: preview30(text), messageId });
      toast('success', '播放完成');
      setStatus('播放完成', 'ok');
    } else if (mySeq === speakSeq && stopRequested) {
      updateStatus('idle', { preview: preview30(text), messageId: null });
    }
  } catch (e) {
    if (e && (e.name==='AbortError')) { console.log('[Fish Audio TTS] 合成请求已取消（被新消息打断）'); return; }
    if (mySeq !== speakSeq) { console.log('[Fish Audio TTS] 旧队列失败已忽略（已被新消息取代）', e); return; }
    const reason = e.message || String(e);
    updateStatus('error', { error: reason, preview: preview30(text), messageId });
    setStatus(reason, 'error');
    toast('error', '生成失败：' + reason);
  } finally { if (mySeq===speakSeq) isPlayingQueue = false; }
}

// ---- 事件：角色回复自动朗读 ----
function handleMessage(messageId) {
  const s = getSettings();
  if (!s.autoplay) return;
  const context = SillyTavern.getContext();
  const chat = context.chat;
  if (!chat || messageId == null || !chat[messageId]) return;
  const msg = chat[messageId];
  if (!msg || !msg.mes) return;
  if (s.onlyCharacter && msg.is_user) return;
  if (msg.is_system) return;
  const key = `${messageId}:${msg.mes.slice(0, 120)}`;
  if (spokenKeys.has(key)) return;
  spokenKeys.add(key);
  // 只保留最近 100 条去重记录
  if (spokenKeys.size > 100) spokenKeys.delete(spokenKeys.values().next().value);
  speak(msg.mes, messageId);
}

function bindEvents() {
  const context = SillyTavern.getContext();
  const { eventSource, event_types } = context;
  if (!eventSource || !event_types) return;
  if (event_types.MESSAGE_RECEIVED) {
    eventSource.on(event_types.MESSAGE_RECEIVED, (id) => handleMessage(id));
  }
  if (event_types.CHARACTER_MESSAGE_RENDERED) {
    // 渲染完成作为兜底：handleMessage 内部有去重，不会重复读
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, (id) => handleMessage(id));
  }
}

// ---- 设置面板 ----
function loadSettingsUI() {
  const s = getSettings();
  $('#fish_tts_api_key').val(s.apiKey || '');
  $('#fish_tts_model').val(s.model || 's3-pro-free');
  $('#fish_tts_reference_id').val(s.referenceId || '');
  $('#fish_tts_format').val(s.format || 'mp3');
  $('#fish_tts_speed').val(s.speed || 1);
  $('#fish_tts_speed_value').text(Number(s.speed || 1).toFixed(1));
  $('#fish_tts_autoplay').prop('checked', !!s.autoplay);
  $('#fish_tts_only_character').prop('checked', !!s.onlyCharacter);
  $('#fish_tts_auto_emotion').prop('checked', s.autoEmotion !== false);
  $('#fish_tts_custom_strip_tags').val(s.customStripTags || '');
  $('#fish_tts_paid_warning').toggle(s.model === 's3-pro');
}

function bindSettingsUI() {
  const { saveSettingsDebounced } = SillyTavern.getContext();
  const s = getSettings();
  const save = () => saveSettingsDebounced();
  $('#fish_tts_api_key').on('input', function () { s.apiKey = $(this).val(); save(); });
  $('#fish_tts_model').on('change', function () {
    s.model = $(this).val(); $('#fish_tts_paid_warning').toggle(s.model === 's3-pro'); save();
  });
  $('#fish_tts_reference_id').on('input', function () { s.referenceId = $(this).val(); save(); });
  $('#fish_tts_format').on('change', function () { s.format = $(this).val(); save(); });
  $('#fish_tts_speed').on('input', function () {
    s.speed = Number($(this).val()); $('#fish_tts_speed_value').text(s.speed.toFixed(1)); save();
  });
  $('#fish_tts_autoplay').on('change', function () { s.autoplay = $(this).prop('checked'); save(); });
  $('#fish_tts_only_character').on('change', function () { s.onlyCharacter = $(this).prop('checked'); save(); });
  $('#fish_tts_auto_emotion').on('change', function () { s.autoEmotion = $(this).prop('checked'); save(); });
  $('#fish_tts_custom_strip_tags').on('input', function () { s.customStripTags = $(this).val(); save(); });
  $('#fish_tts_test_btn').on('click', () => speak('你好，我是 Fish Audio 语音测试。[excited] 很高兴认识你！'));
  $('#fish_tts_stop_btn').on('click', () => { cancelCurrent('用户点击停止播放'); stopAudio(true); updateStatus('idle',{messageId:null}); setStatus('已停止播放'); toast('info','已停止播放'); });
  $('#fish_tts_replay_btn').on('click', async () => {
    if (lastBlob) { stopRequested = false; try { await playBlob(lastBlob); } catch (e) { setStatus(e.message, 'error'); } }
    else if (lastText) speak(lastText, currentMessageId);
    else setStatus('还没有可重播的内容');
  });
}

jQuery(async () => {
  getSettings();
  try {
    const html = await $.get(`${extensionFolderPath}/settings.html`);
    $('#extensions_settings2').append(html);
  } catch (e) {
    console.warn('[Fish Audio TTS] settings.html 加载失败，尝试备用路径', e);
    try {
      const html2 = await $.get(`scripts/extensions/third-party/fish-audio-tts/settings.html`);
      $('#extensions_settings2').append(html2);
    } catch (_) {}
  }
  loadSettingsUI();
  bindSettingsUI();
  bindEvents();
  updateStatus('idle', { preview: '', messageId: null });
  ensureFloatBar();
  console.log('[Fish Audio TTS] 已加载 v1.3.0');
});
