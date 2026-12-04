// Fish Audio TTS - SillyTavern Extension v2.2.0
// v2.2.0: 正文一次、对话一次，播的时候再切交替播 — 生成只调两次 Fish：全部正文拼一段（[break] 分隔）用正文音声调一次、全部对话拼一段用对话音声调一次（没设分开只调一次）；生成走带时间戳接口 /v1/tts/stream/with-timestamp 拿字级时间戳，算出每个小段在长音频里的起止，Web Audio 解码后按原文交替顺序切着播；时间戳拿不到按字数比例兜底切并在状态区提示；暂停暂停当前切段、±10 秒在整个交替队列时间轴上跳
// v2.1.0: 取消 800 字切块，全部生成 — 不再按 800 字把长文切成多段，整条消息按正文/对话类型一次生成完（Fish API 一次最多 10,000 字符，整条消息一般都在范围内，直接一次发过去）；没设正文对话分开（开关关了、或两组音声/速度都一样）时整条只调一次 Fish、只生成一次、只播一段；设了分开时把连续同类型合并成一大段再生成，正文变对话、对话变正文才换一段，一条消息通常正文一段+对话一段共两次，交替多就按交替次数算，不再按 800 字多切；只有整段超过 10,000 字符时才按 10,000 上限兜底切；边播边预生成保留（第一段播时后台提前生成第二段，只有一段时不用预生成）
// v2.0.0: 判断引号里是对话还是拟声词/物品声，改成最简单的字数规则，不再靠内置拟声词表，也不用复杂的句子结构判断 — 引号“”里的内容少于 5 个字就归正文（按正文音声/速度读），5 个字及以上才算对话（用对话音声/速度）；内置拟声词表只作兜底（内容明明是词表里那种拟声词时才补判正文），不是主要判断；自定义拟声词只是可选补充，不填完全能用；改判后按 v1.8.0 合并规则并入前后正文一起读，不单独成段；开关「拟声词按正文读」默认开、关了回到引号里都算对话
// 角色回复自动调用 Fish Audio 合成语音并播放
// v1.5.0: 悬浮窗常驻（空闲也显示状态+当前音声名、不再自动消失）/ 可收起成小圆 pill（喇叭+状态点、状态记住）/ pill 可拖动且与展开共用位置记忆、拖动不误触展开
// v1.6.0: 边播边预生成 — 播放当前段时后台提前合成后面 2 段并缓存（并发最多 2 个），段间不用等 API；停止/新消息打断时取消预生成并清缓存；单段失败只报那一段；状态区同时显示合成进度和播放进度
// v1.7.0: 切块改为每段最多 800 字；正文/对话分音声分速度 — 引号内为对话、引号外为正文，按引号边界切成小段、各用自己的音声和速度合成再顺序播放；分开开关默认开，音声没填回退主音声、速度没填用 1.0；失败写清是正文段还是对话段
// v1.8.0: 修 v1.7.0 切得太碎 — 不再每遇到一个引号就单独合成一段。先按引号分出正文/对话小段，再把连续同类型小段合并到接近 800 字才合成一段，只有类型真的变了才换段；两组音声+速度实际一样时完全不按引号切、直接按 800 字切块；不超过 20 字的很短小段（如只有几个字的对话）不单独合成，并入前一段（开头的小段并入后一段），避免几秒钟一段
// v1.4.0: 多音声保存切换 / 悬浮窗可拖动并记住位置 / 暂停继续、停止生成、手动生成、快进后退10秒+进度时间
// v1.3.0: 思维链不读 — 合成前整块删除 <think> 等推理/隐藏块，只剩思维链时跳过不合成
// v1.2.0: 状态反馈 — 设置面板状态区 / toastr / 右下角浮动条 / 消息旁喇叭图标 / 新消息打断旧音频
const extensionName = 'fish-audio-tts';
const extensionFolderPath = `scripts/extensions/third-party/${extensionName}`;
const API_URL = 'https://api.fish.audio/v1/tts';
const TIMESTAMP_API_URL = 'https://api.fish.audio/v1/tts/stream/with-timestamp';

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
  savedVoices: [],
  selectedVoiceId: '',
  floatPos: null,
  floatCollapsed: false,
  splitVoices: true,
  narrationVoiceId: '',
  narrationReferenceId: '',
  narrationSpeed: 1.0,
  dialogueVoiceId: '',
  dialogueReferenceId: '',
  dialogueSpeed: 1.0,
  onomatopoeiaAsNarration: true,
  customOnomatopoeia: '',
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
// ---- v1.6.0 预生成：在途合成请求的 AbortController 集合 + 预生成缓存（打断时统一取消/清空） ----
let activeSynthControllers = new Set();
let prefetchCache = new Map();
let currentMessageId = null;
let currentRawText = '';
let floatHideTimer = null;
const STATUS_LABELS = { idle: '空闲', generating: '正在生成语音…', playing: '播放中', paused: '已暂停', error: '生成失败', done: '已完成', skipped: '已跳过：只有思维链，无正文可读' };
let isPaused = false;
let progressTimer = null;
let currentStatus = { status: 'idle', label: '空闲', preview: '', time: '', error: '', messageId: null, detail: '' };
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
function applyFloatPos(el){
  try{
    const pos=getSettings().floatPos;
    if(pos && typeof pos.left==='number' && typeof pos.top==='number'){
      const maxL=Math.max(0,window.innerWidth-el.offsetWidth);
      const maxT=Math.max(0,window.innerHeight-el.offsetHeight);
      el.style.left=Math.min(Math.max(0,pos.left),maxL||pos.left)+'px';
      el.style.top=Math.min(Math.max(0,pos.top),maxT||pos.top)+'px';
      el.style.right='auto'; el.style.bottom='auto';
    }
  }catch(_){}
}
function saveFloatPos(el){
  try{
    const r=el.getBoundingClientRect();
    const s=getSettings(); s.floatPos={left:Math.round(r.left),top:Math.round(r.top)};
    const ctx=SillyTavern.getContext(); if(ctx&&ctx.saveSettingsDebounced) ctx.saveSettingsDebounced();
  }catch(_){}
}
function getCurrentVoiceName(){
  try{
    const s=getSettings();
    const list=Array.isArray(s.savedVoices)?s.savedVoices:[];
    if(s.selectedVoiceId){ const v=list.find(x=>x.id===s.selectedVoiceId); if(v && v.name) return String(v.name); }
    const ref=String(s.referenceId||'').trim();
    if(ref) return '自定义音色 '+ref.slice(0,8);
    return '默认音色';
  }catch(_){ return '默认音色'; }
}
function isFloatCollapsed(){
  try{ return !!getSettings().floatCollapsed; }catch(_){ return false; }
}
function setFloatCollapsed(collapsed, el){
  try{ const s=getSettings(); s.floatCollapsed=!!collapsed; persistSettings(); }catch(_){}
  const bar=el||document.querySelector('#fish-tts-float');
  if(bar){ bar.classList.toggle('fish-tts-collapsed', !!collapsed); bar.classList.add('fish-tts-float-show'); }
}
function applyFloatCollapsed(el){
  if(!el) return;
  el.classList.toggle('fish-tts-collapsed', isFloatCollapsed());
}
function bindFloatDrag(el){
  const handle=el.querySelector('.fish-tts-drag-handle'); if(!handle||handle.dataset.bound) return; handle.dataset.bound='1';
  let drag=null;
  const onDown=(e)=>{
    // 只从把手开始拖，避免误触里面的按钮
    const pt=e.touches?e.touches[0]:e;
    const r=el.getBoundingClientRect();
    drag={dx:pt.clientX-r.left,dy:pt.clientY-r.top};
    el.style.left=r.left+'px'; el.style.top=r.top+'px'; el.style.right='auto'; el.style.bottom='auto';
    if(e.preventDefault) e.preventDefault();
  };
  const onMove=(e)=>{
    if(!drag) return;
    const pt=e.touches?e.touches[0]:e;
    let L=pt.clientX-drag.dx, T=pt.clientY-drag.dy;
    L=Math.min(Math.max(0,L),Math.max(0,window.innerWidth-el.offsetWidth));
    T=Math.min(Math.max(0,T),Math.max(0,window.innerHeight-el.offsetHeight));
    el.style.left=L+'px'; el.style.top=T+'px';
    if(e.preventDefault) e.preventDefault();
  };
  const onUp=()=>{ if(drag){ drag=null; saveFloatPos(el); } };
  handle.addEventListener('mousedown',onDown);
  handle.addEventListener('touchstart',onDown,{passive:false});
  window.addEventListener('mousemove',onMove);
  window.addEventListener('touchmove',onMove,{passive:false});
  window.addEventListener('mouseup',onUp);
  window.addEventListener('touchend',onUp);
}
let pillSuppressExpandUntil = 0;
function bindPillDrag(el){
  const pill=el.querySelector('.fish-tts-pill'); if(!pill||pill.dataset.bound) return; pill.dataset.bound='1';
  let drag=null;
  const onDown=(e)=>{
    const pt=e.touches?e.touches[0]:e;
    const r=el.getBoundingClientRect();
    drag={dx:pt.clientX-r.left, dy:pt.clientY-r.top, sx:pt.clientX, sy:pt.clientY, moved:false, t:Date.now()};
    el.style.left=r.left+'px'; el.style.top=r.top+'px'; el.style.right='auto'; el.style.bottom='auto';
  };
  const onMove=(e)=>{
    if(!drag) return;
    const pt=e.touches?e.touches[0]:e;
    const dist=Math.hypot(pt.clientX-drag.sx, pt.clientY-drag.sy);
    if(dist>6) drag.moved=true;
    if(!drag.moved) return;
    let L=pt.clientX-drag.dx, T=pt.clientY-drag.dy;
    L=Math.min(Math.max(0,L),Math.max(0,window.innerWidth-el.offsetWidth));
    T=Math.min(Math.max(0,T),Math.max(0,window.innerHeight-el.offsetHeight));
    el.style.left=L+'px'; el.style.top=T+'px';
    if(e.preventDefault) e.preventDefault();
  };
  const onUp=()=>{
    if(!drag) return;
    const wasMoved=drag.moved;
    const held=Date.now()-drag.t;
    drag=null;
    if(wasMoved){
      pillSuppressExpandUntil=Date.now()+400;
      saveFloatPos(el);
    } else if(held>600){
      // 长按不展开，避免长按/准备拖动时误触
      pillSuppressExpandUntil=Date.now()+400;
    }
  };
  pill.addEventListener('mousedown',onDown);
  pill.addEventListener('touchstart',onDown,{passive:true});
  window.addEventListener('mousemove',onMove);
  window.addEventListener('touchmove',onMove,{passive:false});
  window.addEventListener('mouseup',onUp);
  window.addEventListener('touchend',onUp);
  pill.addEventListener('click',(ev)=>{
    ev.stopPropagation();
    if(Date.now()<pillSuppressExpandUntil) return;
    if(drag && drag.moved) return;
    setFloatCollapsed(false, el);
    renderFloatBar();
  });
}
function ensureFloatBar(){
  let el=document.querySelector('#fish-tts-float');
  if(el) return el;
  el=document.createElement('div'); el.id='fish-tts-float';
  el.innerHTML='<span class="fish-tts-pill" title="点击展开 Fish Audio TTS 悬浮窗"><span class="fish-tts-pill-icon">🔊</span><span class="fish-tts-pill-dot"></span></span>'
    +'<span class="fish-tts-drag-handle" title="按住拖动移动位置">⠿</span>'
    +'<span class="fish-tts-float-icon"></span><span class="fish-tts-float-text"></span>'
    +'<span class="fish-tts-float-voice" title="当前音声"></span>'
    +'<span class="fish-tts-float-time">0:00 / 0:00</span>'
    +'<span class="fish-tts-float-controls">'
    +'<button type="button" class="fish-tts-float-btn" data-act="back10" title="后退 10 秒">⏪10</button>'
    +'<button type="button" class="fish-tts-float-btn" data-act="pause" title="暂停 / 继续">⏸ 暂停</button>'
    +'<button type="button" class="fish-tts-float-btn" data-act="fwd10" title="快进 10 秒">10⏩</button>'
    +'<button type="button" class="fish-tts-float-btn" data-act="stopgen" title="停止生成">⏹ 停止</button>'
    +'<button type="button" class="fish-tts-float-btn" data-act="manual" title="手动生成最后一条角色消息">▶ 生成</button>'
    +'</span>'
    +'<button type="button" class="fish-tts-float-collapse" title="收起悬浮窗">−</button>';
  el.querySelector('.fish-tts-float-collapse').addEventListener('click',(ev)=>{ ev.stopPropagation(); setFloatCollapsed(true, el); renderFloatBar(); });
  el.querySelectorAll('.fish-tts-float-btn').forEach(btn=>{
    btn.addEventListener('click',(ev)=>{ ev.stopPropagation(); const act=btn.dataset.act;
      if(act==='pause') pauseResume();
      else if(act==='stopgen') stopGeneration();
      else if(act==='manual') manualGenerate();
      else if(act==='back10') seekBy(-10);
      else if(act==='fwd10') seekBy(10);
    });
  });
  document.body.appendChild(el);
  bindFloatDrag(el);
  bindPillDrag(el);
  applyFloatCollapsed(el);
  el.classList.add('fish-tts-float-show');
  requestAnimationFrame(()=>{ applyFloatPos(el); applyFloatCollapsed(el); el.classList.add('fish-tts-float-show'); });
  return el;
}
function renderFloatBar(){
  const el=ensureFloatBar(); if(!el) return;
  const icon=el.querySelector('.fish-tts-float-icon'); const txt=el.querySelector('.fish-tts-float-text');
  const voiceEl=el.querySelector('.fish-tts-float-voice');
  // v1.5.0 常驻：任何状态都保持显示，不再自动隐藏
  el.classList.add('fish-tts-float-show');
  applyFloatCollapsed(el);
  el.dataset.status=currentStatus.status||'idle';
  if(voiceEl) voiceEl.textContent='🎙 '+getCurrentVoiceName();
  el.classList.remove('fish-tts-float-error','fish-tts-float-playing','fish-tts-float-paused');
  const pauseBtn=el.querySelector('[data-act="pause"]'); if(pauseBtn) pauseBtn.textContent=isPaused?'▶ 继续':'⏸ 暂停';
  if(currentStatus.status==='generating'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='<span class="fish-tts-spinner"></span>'; txt.textContent=currentStatus.detail||'正在生成语音…'; }
  else if(currentStatus.status==='playing'){ el.classList.add('fish-tts-float-show','fish-tts-float-playing'); icon.innerHTML='🔊'; txt.textContent=currentStatus.detail||'播放中'; }
  else if(currentStatus.status==='paused'){ el.classList.add('fish-tts-float-show','fish-tts-float-paused'); icon.innerHTML='⏸'; txt.textContent='已暂停'; }
  else if(currentStatus.status==='error'){ el.classList.add('fish-tts-float-show','fish-tts-float-error'); icon.innerHTML='⚠'; txt.textContent='生成失败：'+(currentStatus.error||'未知错误'); }
  else if(currentStatus.status==='done'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='✓'; txt.textContent='已完成'; }
  else if(currentStatus.status==='skipped'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='⊘'; txt.textContent='已跳过：只有思维链，无正文可读'; }
  else { el.classList.add('fish-tts-float-show'); icon.innerHTML='🔊'; txt.textContent='空闲'; }
  if(floatHideTimer){ clearTimeout(floatHideTimer); floatHideTimer=null; }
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
  const label= opts.label || STATUS_LABELS[status]||status;
  const preview= opts.preview!==undefined? opts.preview : (opts.text? preview30(opts.text): currentStatus.preview);
  const time= fmtTime();
  const error= status==='error'? (opts.error||'') : (opts.error!==undefined? opts.error: (status==='generating'||status==='playing'? '' : currentStatus.error));
  currentStatus={status,label,preview,time,error: status==='error'?error:'',messageId: opts.messageId!==undefined?opts.messageId:currentStatus.messageId,detail: opts.detail!==undefined?opts.detail:(opts.label||'')};
  // 控制台
  const logMsg=`[Fish Audio TTS] 状态: ${label} | 消息: ${preview||'—'} | 时间: ${time}`+(currentStatus.error?` | 失败原因: ${currentStatus.error}`:'');
  if(status==='error') console.error(logMsg); else console.log(logMsg);
  // 设置面板
  try{
    const badge=document.querySelector('#fish_tts_state_badge');
    if(badge){ badge.textContent=(STATUS_LABELS[status]||label); badge.className='fish-tts-badge fish-tts-badge-'+status; }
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
    else if(status==='paused') setMsgIconState(opts.messageId,'playing');
    else if(status==='error') setMsgIconState(opts.messageId,'error');
    else if(status==='done') setMsgIconState(opts.messageId,'done');
    else if(status==='skipped') setMsgIconState(opts.messageId,'skipped');
  }
}
function cancelCurrent(reason){
  speakSeq++; stopRequested=true; isPaused=false;
  try{ if(currentAbort) currentAbort.abort(); }catch(_){}
  currentAbort=null;
  // v1.6.0: 同时取消后台正在预生成的请求、清掉预生成缓存，不再继续生成/播放旧的段
  try{ activeSynthControllers.forEach(c=>{ try{ c.abort(); }catch(_){} }); }catch(_){}
  activeSynthControllers.clear();
  try{ if(prefetchCache) prefetchCache.clear(); }catch(_){}
  prefetchCache = new Map();
  stopAudio(false);
  console.log('[Fish Audio TTS] 已打断上一条（含取消预生成、清空缓存）', reason||'');
}


// ---- v1.4.0 我的音声：多保存 / 切换 / 改名 / 删除 ----
function getSavedVoices(){ try{ const v=getSettings().savedVoices; return Array.isArray(v)?v:[]; }catch(_){ return []; } }
function persistSettings(){ try{ const ctx=SillyTavern.getContext(); if(ctx&&ctx.saveSettingsDebounced) ctx.saveSettingsDebounced(); }catch(_){} }
function renderVoiceUI(){
  try{ if(document.querySelector('#fish-tts-float')) renderFloatBar(); }catch(_){}
  const list=getSavedVoices();
  const sel=document.querySelector('#fish_tts_saved_voices');
  const curId=(getSettings().selectedVoiceId||'');
  if(sel){
    sel.innerHTML='';
    if(!list.length){ const o=document.createElement('option'); o.value=''; o.textContent='— 还没有保存的音声 —'; sel.appendChild(o); }
    else { const ph=document.createElement('option'); ph.value=''; ph.textContent='— 选择一个音声切换 —'; sel.appendChild(ph);
      list.forEach(v=>{ const o=document.createElement('option'); o.value=v.id; o.textContent=v.name+'（'+(v.model||'s3-pro-free')+'）'; sel.appendChild(o); });
      if(curId && list.some(v=>v.id===curId)) sel.value=curId;
    }
  }
  try{ renderDualVoiceSelects(); }catch(_){}
  const box=document.querySelector('#fish_tts_voice_list');
  if(box){
    box.innerHTML='';
    if(!list.length){ box.innerHTML='<small>还没有保存的音声。先填好 reference_id 和模型，起个名字，点「保存当前音声」。</small>'; }
    else list.forEach(v=>{
      const row=document.createElement('div'); row.className='fish-tts-voice-item';
      const info=document.createElement('span'); info.textContent=v.name+' · '+(v.model||'')+' · '+((v.referenceId||'').slice(0,18)||'默认音色');
      const btn=document.createElement('button'); btn.type='button'; btn.className='menu_button'; btn.textContent='使用';
      btn.addEventListener('click',()=>applyVoice(v.id));
      row.appendChild(info); row.appendChild(btn); box.appendChild(row);
    });
  }
}
function renderDualVoiceSelects(){
  try{
    const s=getSettings(); const list=getSavedVoices();
    const fill=(selId, curId)=>{
      const sel=document.querySelector(selId); if(!sel) return;
      sel.innerHTML='';
      const ph=document.createElement('option'); ph.value=''; ph.textContent='— 不选（用下面填的 ID / 回退主音声） —'; sel.appendChild(ph);
      list.forEach(v=>{ const o=document.createElement('option'); o.value=v.id; o.textContent=v.name+'（'+(v.model||'s3-pro-free')+'）'; sel.appendChild(o); });
      if(curId && list.some(v=>v.id===curId)) sel.value=curId; else sel.value='';
    };
    fill('#fish_tts_narration_voice', s.narrationVoiceId||'');
    fill('#fish_tts_dialogue_voice', s.dialogueVoiceId||'');
  }catch(_){}
}
function applyVoice(id){
  const v=getSavedVoices().find(x=>x.id===id); if(!v) return;
  const s=getSettings(); s.referenceId=v.referenceId||''; s.model=v.model||'s3-pro-free'; s.selectedVoiceId=v.id; persistSettings();
  const ref=document.querySelector('#fish_tts_reference_id'); if(ref) ref.value=s.referenceId;
  const mdl=document.querySelector('#fish_tts_model'); if(mdl) mdl.value=s.model;
  const warn=document.querySelector('#fish_tts_paid_warning'); if(warn) warn.style.display=(s.model==='s3-pro')?'block':'none';
  const nameEl=document.querySelector('#fish_tts_voice_name'); if(nameEl) nameEl.value=v.name||'';
  renderVoiceUI(); toast('success','已切换音声：'+v.name); console.log('[Fish Audio TTS] 已切换音声', v);
}
function saveCurrentVoice(){
  const s=getSettings();
  const nameEl=document.querySelector('#fish_tts_voice_name');
  let name=nameEl?String(nameEl.value||'').trim():'';
  const refId=String(s.referenceId||'').trim(); const model=s.model||'s3-pro-free';
  if(!name) name=refId?('音声 '+refId.slice(0,8)):'默认音色';
  const list=getSavedVoices();
  const existing=list.find(v=>v.referenceId===refId && v.model===model);
  if(existing){ existing.name=name; s.selectedVoiceId=existing.id; }
  else {
    const v={id:'v'+Date.now().toString(36)+Math.floor(Math.random()*999), name, referenceId:refId, model};
    list.push(v); s.selectedVoiceId=v.id;
  }
  s.savedVoices=list; persistSettings(); renderVoiceUI();
  toast('success','已保存音声：'+name+'（共 '+list.length+' 个）');
}
function renameSelectedVoice(){
  const sel=document.querySelector('#fish_tts_saved_voices');
  const id=(sel&&sel.value)||getSettings().selectedVoiceId||'';
  const list=getSavedVoices(); const v=list.find(x=>x.id===id);
  if(!v){ toast('warning','请先在下拉里选中要改名的音声'); return; }
  const nameEl=document.querySelector('#fish_tts_voice_name');
  let name=nameEl?String(nameEl.value||'').trim():'';
  if(!name){ try{ name=String(window.prompt('输入新名字', v.name)||'').trim(); }catch(_){} }
  if(!name) return;
  v.name=name; getSettings().savedVoices=list; persistSettings(); renderVoiceUI(); toast('success','已改名：'+name);
}
function deleteSelectedVoice(){
  const sel=document.querySelector('#fish_tts_saved_voices');
  const id=(sel&&sel.value)||getSettings().selectedVoiceId||'';
  const list=getSavedVoices(); const idx=list.findIndex(x=>x.id===id);
  if(idx<0){ toast('warning','请先在下拉里选中要删除的音声'); return; }
  const removed=list.splice(idx,1)[0];
  const s=getSettings(); s.savedVoices=list; if(s.selectedVoiceId===id) s.selectedVoiceId='';
  persistSettings(); renderVoiceUI(); toast('info','已删除音声：'+(removed?removed.name:''));
}
// ---- v1.4.0 播放控制：暂停/继续、停止生成、手动生成、±10秒 ----
// ==== v2.2.0 交替播放队列引擎（Web Audio）：正文/对话各生成一次长音频，
// 播的时候按原文交替顺序、按时间段切出来依次播。暂停 = 暂停当前切段；
// ±10 秒在整个交替队列的时间轴上跳，不只在一段长音频里跳。====
let audioCtx = null;
let playQueue = []; // [{buffer, start, end, type, text, globalStart, duration}]
let queueIndex = -1;
let currentSource = null;
let queueStartedAtCtx = 0; // 当前切段开始播放时的 ctx.currentTime
let queueTotalDuration = 0;
let queueResolve = null;
let queueSeq = -1;
let queueOnSliceStart = null;
function getAudioCtx(){
  if (audioCtx) return audioCtx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  audioCtx = new AC();
  return audioCtx;
}
function getQueuePosition(){
  if (!playQueue.length || queueIndex < 0 || queueIndex >= playQueue.length) return 0;
  const item = playQueue[queueIndex];
  if (!currentSource) return item.globalStart;
  const ctx = getAudioCtx(); if (!ctx) return item.globalStart;
  const elapsed = Math.max(0, ctx.currentTime - queueStartedAtCtx);
  return Math.min(item.globalStart + item.duration, item.globalStart + elapsed);
}
function formatClock(sec){
  if(!isFinite(sec)||sec==null||sec<0) sec=0; sec=Math.floor(sec);
  return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
}
function updateProgressDisplay(){
  let cur=0, dur=0;
  if (playQueue.length){ cur=getQueuePosition(); dur=queueTotalDuration; }
  else if(currentAudio){ try{ cur=currentAudio.currentTime||0; dur=currentAudio.duration||0; }catch(_){} }
  const txt=formatClock(cur)+' / '+formatClock(dur);
  const el=document.querySelector('#fish_tts_progress'); if(el) el.textContent=txt;
  const ft=document.querySelector('.fish-tts-float-time'); if(ft) ft.textContent=txt;
  const pb=document.querySelector('#fish_tts_pause_btn'); if(pb) pb.textContent=isPaused?'继续播放':'暂停 / 继续';
}
function startProgressTimer(){
  stopProgressTimer();
  progressTimer=setInterval(updateProgressDisplay,250); updateProgressDisplay();
}
function stopProgressTimer(){ if(progressTimer){ clearInterval(progressTimer); progressTimer=null; } }
function startQueueSlice(idx, offsetInSlice = 0){
  const ctx = getAudioCtx(); if (!ctx) return false;
  const item = playQueue[idx]; if (!item) return false;
  stopCurrentSource();
  queueIndex = idx;
  const src = ctx.createBufferSource();
  src.buffer = item.buffer;
  src.connect(ctx.destination);
  const dur = Math.max(0.05, item.duration - offsetInSlice);
  src.onended = () => {
    if (currentSource !== src) return; // 被 seek / stop 换掉了，忽略
    currentSource = null;
    if (stopRequested || queueSeq !== speakSeq) { finishQueue(); return; }
    if (queueIndex + 1 < playQueue.length) startQueueSlice(queueIndex + 1, 0);
    else finishQueue();
  };
  currentSource = src;
  queueStartedAtCtx = ctx.currentTime - offsetInSlice;
  try { src.start(0, item.start + offsetInSlice, dur); } catch(e){ console.warn('[Fish Audio TTS] 切段播放失败', e); finishQueue(); return false; }
  if (typeof queueOnSliceStart === 'function') { try { queueOnSliceStart(idx, playQueue.length); } catch(_){} }
  updateProgressDisplay();
  return true;
}
function stopCurrentSource(){
  if (currentSource){ const s = currentSource; currentSource = null; s.onended = null; try { s.stop(); } catch(_){} try { s.disconnect(); } catch(_){} }
}
function finishQueue(){
  stopCurrentSource();
  const r = queueResolve; queueResolve = null;
  playQueue = []; queueIndex = -1; queueTotalDuration = 0;
  isPaused = false; stopProgressTimer(); updateProgressDisplay();
  if (r) r();
}
// items: [{buffer, start, end, type, text}]，按数组顺序交替播放；返回播完/被停时 resolve 的 Promise
function playQueueItems(items, seq, onSliceStart){
  return new Promise((resolve) => {
    const ctx = getAudioCtx();
    if (!ctx || !items || !items.length){ resolve(); return; }
    stopCurrentSource();
    let g = 0;
    playQueue = items.map(it => { const d = Math.max(0, it.end - it.start); const o = { ...it, duration: d, globalStart: g }; g += d; return o; }).filter(it => it.duration > 0.03);
    queueTotalDuration = g; queueSeq = seq; queueResolve = resolve; queueOnSliceStart = onSliceStart || null;
    isPaused = false;
    if (ctx.state === 'suspended') ctx.resume().catch(()=>{});
    startProgressTimer();
    if (!startQueueSlice(0, 0)){ finishQueue(); }
  });
}
async function decodeBlobToBuffer(blob){
  const ctx = getAudioCtx(); if (!ctx) throw new Error('浏览器不支持 Web Audio');
  const ab = await blob.arrayBuffer();
  return await ctx.decodeAudioData(ab.slice(0));
}
function pauseResume(){
  // v2.2.0：交替队列播放中，暂停 = 暂停当前切段（挂起整个 AudioContext，位置不走）
  if (playQueue.length && currentSource){
    const ctx = getAudioCtx(); if (!ctx) return;
    try{
      if (ctx.state === 'running'){ ctx.suspend().catch(()=>{}); isPaused=true; updateStatus('paused',{preview:currentStatus.preview,messageId:currentMessageId}); }
      else { ctx.resume().catch(()=>{}); isPaused=false; updateStatus('playing',{preview:currentStatus.preview,messageId:currentMessageId}); }
    }catch(e){ console.warn('[Fish Audio TTS] 暂停/继续失败',e); }
    updateProgressDisplay(); renderFloatBar(); return;
  }
  if(!currentAudio){ toast('warning','现在没有正在播放的音频'); return; }
  try{
    if(currentAudio.paused){ currentAudio.play().catch(()=>{}); isPaused=false; updateStatus('playing',{preview:currentStatus.preview,messageId:currentMessageId}); }
    else { currentAudio.pause(); isPaused=true; updateStatus('paused',{preview:currentStatus.preview,messageId:currentMessageId}); }
  }catch(e){ console.warn('[Fish Audio TTS] 暂停/继续失败',e); }
  updateProgressDisplay(); renderFloatBar();
}
function stopGeneration(){
  cancelCurrent('用户点击停止生成');
  stopAudio(true); isPaused=false; stopProgressTimer(); updateProgressDisplay();
  updateStatus('idle',{preview:'',messageId:null}); setStatus('已停止生成'); toast('info','已停止生成');
}
function seekBy(delta){
  // v2.2.0：在整个交替队列的时间轴上前后跳 10 秒，跨切段、跨正文/对话都可以
  if (playQueue.length){
    const target = Math.min(Math.max(0, getQueuePosition() + Number(delta||0)), Math.max(0, queueTotalDuration - 0.05));
    let idx = playQueue.findIndex(it => target >= it.globalStart && target < it.globalStart + it.duration);
    if (idx < 0) idx = playQueue.length - 1;
    const offset = Math.max(0, target - playQueue[idx].globalStart);
    const ctx = getAudioCtx(); if (ctx && ctx.state === 'suspended' && !isPaused) ctx.resume().catch(()=>{});
    if (isPaused){ // 暂停中 seek：先恢复再定位，播到目标后由用户再暂停
      const c = getAudioCtx(); if (c) c.resume().catch(()=>{}); isPaused = false;
    }
    startQueueSlice(idx, offset);
    updateProgressDisplay(); return;
  }
  if(!currentAudio){ toast('warning','现在没有可快进/后退的音频'); return; }
  try{
    const dur=isFinite(currentAudio.duration)?currentAudio.duration:0;
    let nt=(currentAudio.currentTime||0)+Number(delta||0);
    if(nt<0) nt=0; if(dur>0 && nt>dur) nt=dur;
    currentAudio.currentTime=nt;
  }catch(e){ console.warn('[Fish Audio TTS] 快进/后退失败',e); }
  updateProgressDisplay();
}
function manualGenerate(){
  try{
    const ctx=SillyTavern.getContext(); const chat=ctx&&ctx.chat;
    if(!chat||!chat.length){ toast('warning','还没有聊天消息可生成'); return; }
    for(let i=chat.length-1;i>=0;i--){
      const m=chat[i];
      if(m && m.mes && !m.is_user && !m.is_system){ speak(m.mes, i); return; }
    }
    toast('warning','没有找到角色消息');
  }catch(e){ toast('error','手动生成失败：'+(e.message||String(e))); }
}


function getSettings() {
  const { extensionSettings } = SillyTavern.getContext();
  if (!extensionSettings[extensionName]) {
    extensionSettings[extensionName] = { ...defaultSettings };
  }
  for (const k of Object.keys(defaultSettings)) {
    if (extensionSettings[extensionName][k] === undefined) {
      extensionSettings[extensionName][k] = Array.isArray(defaultSettings[k]) ? [] : defaultSettings[k];
    }
  }
  if (!Array.isArray(extensionSettings[extensionName].savedVoices)) extensionSettings[extensionName].savedVoices = [];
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

const MAX_API_CHARS = 10000; // Fish API 一次最多 10,000 字符；v2.1.0 起只作兜底上限，不再按 800 字切块
function splitText(text, maxLen = MAX_API_CHARS) {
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

// ---- v1.7.0 正文 / 对话拆分：引号内是对话，引号外是正文 ----
const QUOTE_PAIRS = [
  { open: '\u201C', close: '\u201D' },
  { open: '\u300C', close: '\u300D' },
  { open: '\u300E', close: '\u300F' },
  { open: '"', close: '"' },
];
function splitByDialogue(text){
  const src = String(text || '');
  if (!src) return [];
  const parts = []; let buf = ''; let inDialogue = false; let expectedClose = null;
  const flush = (type) => { if (buf) { parts.push({ text: buf, type }); buf = ''; } };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (!inDialogue) {
      const pair = QUOTE_PAIRS.find(p => p.open === ch);
      if (pair) { flush('narration'); inDialogue = true; expectedClose = pair.close; continue; }
      buf += ch;
    } else {
      if (ch === expectedClose) { flush('dialogue'); inDialogue = false; expectedClose = null; continue; }
      buf += ch;
    }
  }
  flush(inDialogue ? 'dialogue' : 'narration');
  return parts.filter(p => p.text && p.text.trim()).map(p => ({ text: p.text, type: p.type }));
}
// ---- v2.0.0 引号内容改判正文：只看字数，少于 5 个字归正文 ----
// 最简单的规则（用户定）：引号“”里的内容少于 5 个字就不是对话，归正文；
// 5 个字及以上才算对话。例如“滋咕”只有 2 个字 -> 正文；
// “好滑……热乎乎的精液全糊在脚趾缝里了”很长 -> 对话。
// 字数 = 去掉标点、空白和装饰符号（♡ 等）后剩下的字数，标点不占字数。
// 内置拟声词表只作兜底：只有内容完整命中词表、或能由词表里的词拼完、
// 或每个字都在词表字集合里时，才补判正文；它不是主要判断，长句不会命中。
// 自定义拟声词同样只是可选兜底补充，不填完全能用。
const BUILTIN_ONOMATOPOEIA = ['滋咕','滋','啪','啪啪','咕','咕噜','噗','啪嗒','嘶','唔','嗯','啊','哈','呼','吱','嘎吱','哗','咚','砰','嗒','滴答','呼噜','咕嘟','滋滋','啪啪啪'];
function getOnomatopoeiaWords(){
  const words = [...BUILTIN_ONOMATOPOEIA];
  try {
    const custom = String(getSettings().customOnomatopoeia || '');
    for (const w of custom.split(/[,，、;；\s]+/).map(x=>x.trim()).filter(Boolean)) {
      if (!words.includes(w)) words.push(w);
    }
  } catch (_) {}
  return words.sort((a,b)=>b.length-a.length);
}
function onomatopoeiaCore(text){
  return String(text||'').replace(/[\s。．.，、！？!?；;：:…·~～♡♥☆★\-—_“”"「」『』（）()]/g,'').trim();
}
function quotedContentLength(text){
  return [...onomatopoeiaCore(text)].length;
}
function isBuiltinFallbackHit(core){
  if (!core) return false;
  const words = getOnomatopoeiaWords();
  if (words.includes(core)) return true;
  const charSet = new Set();
  for (const w of words) for (const ch of w) charSet.add(ch);
  if ([...core].every(ch => charSet.has(ch))) return true;
  let rest = core;
  while (rest) {
    const hit = words.find(w => rest.startsWith(w));
    if (!hit) break;
    rest = rest.slice(hit.length);
  }
  return rest === '';
}
function isOnomatopoeia(text){
  const core = onomatopoeiaCore(text);
  if (!core) return false;
  // 主要判断：少于 5 个字 -> 不是对话，归正文
  if ([...core].length < 5) return true;
  // 兜底：5 个字及以上，只有明明是拟声词（命中兜底词表）才补判正文
  return isBuiltinFallbackHit(core);
}
function isDialogueQuote(text){
  const core = onomatopoeiaCore(text);
  if (!core) return false;
  return !isOnomatopoeia(text);
}
function reclassifyOnomatopoeia(parts){
  let enabled = true;
  try { enabled = getSettings().onomatopoeiaAsNarration !== false; } catch (_) {}
  if (!enabled) return parts;
  return parts.map(p => (p.type === 'dialogue' && isOnomatopoeia(p.text)) ? { text: p.text, type: 'narration' } : p);
}
// 新名字，同一件事：把引号里少于 5 个字（或兜底命中拟声词）的小段改判正文
const reclassifyShortQuotes = reclassifyOnomatopoeia;
// ---- v1.8.0 合并 / v2.1.0 取消 800 字切块：连续同类型合并成一大段，整段一次生成 ----
// v1.7.0 的做法是每个引号小段各自发一个请求，段数变多、每段变短；
// v1.8.0 先合并连续同类型；v2.1.0 再取消 800 字切块，改成：
//   1) 先合并连续同类型小段（splitByDialogue 本身按引号交替出段，中间只隔着空段 /
//      很短小段时也会出现连续同类型，合并后就是一大段）；
//   2) 引号里少于 5 个字的内容先改判正文（见 reclassifyOnomatopoeia），不会单独成段；
//   3) 合并完的每组整段一次生成，不再按 800 字切；只有整组超过 Fish 上限
//      10,000 字符时，才按 10,000 兜底切（splitText），一般消息不会走到。
const SHORT_SEGMENT_MAX = 20; // 不超过 20 字的小段不单独合成（例如只有几个字的对话）
function mergeConsecutiveSameType(parts){
  const out = [];
  for (const part of parts) {
    if (!part || !part.text || !part.text.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.type === part.type) last.text += part.text;
    else out.push({ text: part.text, type: part.type });
  }
  return out;
}
function absorbShortSegments(groups){
  if (groups.length <= 1) return groups;
  const out = [];
  let pending = ''; // 开头没有前一段可并的短小段文字，先攒着并入后一段
  for (const group of groups) {
    const isShort = group.text.trim().length <= SHORT_SEGMENT_MAX;
    if (isShort) {
      if (out.length) {
        // 并入前一段：文字按原顺序接在前一段后面，音声/速度用前一段那一组
        out[out.length - 1].text += group.text;
      } else {
        pending += group.text;
      }
      continue;
    }
    let merged = { text: pending + group.text, type: group.type };
    pending = '';
    const last = out[out.length - 1];
    // 短小段被并掉后，前后可能变成连续同类型，再合并一次，不要在同类型内部断开
    if (last && last.type === merged.type) last.text += merged.text;
    else out.push(merged);
  }
  if (pending) {
    // 全文只剩短小段时，保留成一段（用第一组的原类型），不要丢字
    if (out.length) out[out.length - 1].text += pending;
    else out.push({ text: pending, type: groups[0].type });
  }
  return out;
}
function splitVoicesAreIdentical(){
  // 正文组和对话组实际生效的音声 + 速度都一样时，按引号切分没有任何区别：
  // resolveVoiceForType 已经处理了回退（没填回退主音声、速度没填用 1.0），
  // 所以没填第二组、或两组填成一样，都会在这里判成一样。
  try {
    const n = resolveVoiceForType('narration');
    const d = resolveVoiceForType('dialogue');
    return String(n.referenceId || '') === String(d.referenceId || '')
      && parseSpeed(n.speed) === parseSpeed(d.speed);
  } catch (_) { return false; }
}
function splitTextTyped(text){
  const s = getSettings();
  const whole = String(text || '');
  if (!whole.trim()) return [];
  if (!s.splitVoices || splitVoicesAreIdentical()) {
    // v2.1.0：没设正文对话分开（开关关了，或两组音声/速度实际一样）：
    // 整条消息只生成一次、只播一段，不切块；只有超过 10,000 字符才兜底切。
    if (whole.length <= MAX_API_CHARS) return [{ text: whole, type: 'narration' }];
    return splitText(whole, MAX_API_CHARS).map(chunk => ({ text: chunk, type: 'narration' }));
  }
  // 设了正文对话分开：按正文/对话类型分开生成。
  // 1) 按引号分出正文/对话小段；v2.0.0：引号里少于 5 个字的小段先改判正文，再走合并，天然并入前后正文不单独成段
  const parts = reclassifyOnomatopoeia(splitByDialogue(whole));
  // 2) 连续同一种类型合并成一大段；正文变对话、对话变正文才换一段，
  //    交替几次就几段，不再按 800 字多切。（v2.1.0 起不再把短段并入邻段：
  //    十几个字的对话也是对话，要用对话音声单独生成；引号里少于 5 个字的
  //    内容已在上一步改判正文，不会单独成段。）
  const groups = mergeConsecutiveSameType(parts);
  // 3) 每组整段一次生成；只有整组超过 10,000 字符时才按上限兜底切。
  const out = [];
  for (const group of groups) {
    if (group.text.length <= MAX_API_CHARS) out.push({ text: group.text, type: group.type });
    else for (const chunk of splitText(group.text, MAX_API_CHARS)) out.push({ text: chunk, type: group.type });
  }
  return out.filter(c => c.text && c.text.trim());
}
function typeLabel(type){ return type === 'dialogue' ? '对话' : '正文'; }
function parseSpeed(v){
  const n = Number(v);
  return (isFinite(n) && n > 0) ? n : 1.0;
}
function resolveVoiceForType(type){
  const s = getSettings();
  const mainRef = String(s.referenceId || '').trim();
  const mainSpeed = parseSpeed(s.speed);
  if (!s.splitVoices) return { referenceId: mainRef, speed: mainSpeed };
  const isDlg = type === 'dialogue';
  const directRef = String(isDlg ? (s.dialogueReferenceId || '') : (s.narrationReferenceId || '')).trim();
  const savedId = isDlg ? (s.dialogueVoiceId || '') : (s.narrationVoiceId || '');
  let ref = directRef;
  if (!ref && savedId) {
    const v = getSavedVoices().find(x => x.id === savedId);
    if (v) ref = String(v.referenceId || '').trim();
  }
  if (!ref) ref = mainRef;
  const rawSpeed = isDlg ? s.dialogueSpeed : s.narrationSpeed;
  const speed = (rawSpeed === '' || rawSpeed == null || Number(rawSpeed) === 0) ? 1.0 : parseSpeed(rawSpeed);
  return { referenceId: ref, speed };
}

// ---- v2.2.0 正文一次、对话一次，播的时候再切交替播 ----
// 生成只调两次 Fish（没设分开时只调一次）：
//   正文：把整条消息里全部正文按原文顺序拼成一段（中间加 [break] 分隔），用正文音声/速度调一次；
//   对话：把全部对话同样拼成一段，用对话音声/速度调一次。
// 播放时再按原文交替顺序切着播：用带时间戳接口拿字级时间戳，算出每个小段在
// 各自长音频里的起止时间，用 Web Audio 解码后按时间段切出来依次播：
// 正文一段、对话一段、再正文一段……时间戳拿不到时按字数比例估算切分（兜底），
// 并在状态区提示「时间戳缺失，按字数比例切，可能有轻微偏差」，顺序不会错。
const JOIN_BREAK = ' [break] ';
function charLen(t){ return [...String(t || '')].length; }
function buildAlternatingPlan(text){
  const whole = String(text || '');
  const s = getSettings();
  if (!whole.trim()) return { split: false, ordered: [], narrationText: '', dialogueText: '', narrationSlices: [], dialogueSlices: [] };
  if (!s.splitVoices || splitVoicesAreIdentical()){
    const one = [{ text: whole, type: 'narration' }];
    return { split: false, ordered: one, narrationText: whole, dialogueText: '', narrationSlices: one, dialogueSlices: [] };
  }
  // 按引号分小段（少于 5 个字的引号内容先改判正文）→ 连续同类型合并，保留原文交替顺序
  const groups = mergeConsecutiveSameType(reclassifyOnomatopoeia(splitByDialogue(whole)));
  const narrationSlices = groups.filter(g => g.type !== 'dialogue');
  const dialogueSlices = groups.filter(g => g.type === 'dialogue');
  return {
    split: dialogueSlices.length > 0,
    ordered: groups,
    narrationText: narrationSlices.map(g => g.text).join(JOIN_BREAK),
    dialogueText: dialogueSlices.map(g => g.text).join(JOIN_BREAK),
    narrationSlices, dialogueSlices,
  };
}
// 按字数比例兜底：小段在长音频里占的时长 = 它字数占同类总字数的比例
function computeRangesByProportion(slices, duration){
  const total = slices.reduce((a, g) => a + charLen(g.text), 0);
  let cum = 0;
  return slices.map(g => {
    const len = charLen(g.text);
    const start = total ? (duration * cum / total) : 0;
    cum += len;
    const end = total ? (duration * cum / total) : duration;
    return { start, end, usedFallback: true };
  });
}
// 用字级时间戳算每个小段的起止：小段按字数在时间戳序列里依次占位
// （[break] 分隔符不发声、不占时间戳）。时间戳条数和总字数对不齐时，
// 按索引比例映射到时间戳上；实在没有时间戳就返回 null 让上层走比例兜底。
function computeRangesFromTimestamps(slices, timestamps, duration){
  if (!timestamps || !timestamps.length) return null;
  const total = slices.reduce((a, g) => a + charLen(g.text), 0);
  if (!total) return null;
  const n = timestamps.length;
  let cum = 0; let usedFallback = false;
  const ranges = slices.map(g => {
    const len = charLen(g.text);
    const i0 = Math.min(n - 1, Math.floor(cum / total * n));
    cum += len;
    const i1 = Math.max(i0 + 1, Math.min(n, Math.ceil(cum / total * n)));
    let start = timestamps[i0] ? Number(timestamps[i0].start) : NaN;
    let end = timestamps[i1 - 1] ? Number(timestamps[i1 - 1].end) : NaN;
    if (!isFinite(start) || !isFinite(end) || end <= start){
      usedFallback = true;
      start = duration * (cum - len) / total; end = duration * cum / total;
    }
    start = Math.max(0, Math.min(duration, start)); end = Math.max(start, Math.min(duration, end));
    return { start, end, usedFallback };
  });
  return { ranges, usedFallback };
}
function resolveSliceRanges(slices, timestamps, duration){
  const byTs = computeRangesFromTimestamps(slices, timestamps, duration);
  if (byTs) return byTs;
  return { ranges: computeRangesByProportion(slices, duration), usedFallback: true };
}

// ---- Fish Audio 调用 ----
function errorMessage(status) {
  if (status === 401) return 'API Key 不对（401）：请检查设置里的 API Key 是否粘贴完整、没有多余空格。';
  if (status === 402) return '付费模型没额度（402）：s3-pro 需要充值 API 额度，请改用免费的 s3-pro-free。';
  if (status === 429) return '请求太频繁（429）：触发限流了，等一会儿再试。';
  if (status === 422) return '参数不对（422）：请检查音色 reference_id、格式和模型是否正确。';
  return `合成失败（HTTP ${status}），请稍后再试。`;
}
function buildTtsBody(text, voiceOpts = {}) {
  const s = getSettings();
  const body = { text, format: s.format || 'mp3' };
  const refId = voiceOpts.referenceId !== undefined ? String(voiceOpts.referenceId || '').trim() : (s.referenceId ? s.referenceId.trim() : '');
  if (refId) body.reference_id = refId;
  const spd = voiceOpts.speed !== undefined ? parseSpeed(voiceOpts.speed) : s.speed;
  if (spd && Number(spd) !== 1) body.prosody = { speed: Number(spd) };
  return body;
}
function ttsHeaders() {
  const s = getSettings();
  return { 'Authorization': `Bearer ${s.apiKey.trim()}`, 'Content-Type': 'application/json', 'model': s.model || 's3-pro-free' };
}
async function synthesize(text, signal, voiceOpts = {}) {
  const s = getSettings();
  if (!s.apiKey) throw new Error('还没填 API Key：请到扩展设置里填 Fish Audio 的 API Key。');
  // 注意：s3-pro-free 不要带 latency 参数，这里全程不传 latency
  const res = await fetch(API_URL, { method: 'POST', signal, headers: ttsHeaders(), body: JSON.stringify(buildTtsBody(text, voiceOpts)) });
  if (!res.ok) throw new Error(errorMessage(res.status));
  return await res.blob();
}
// ---- v2.2.0 带时间戳合成：POST /v1/tts/stream/with-timestamp ----
// 返回 { blob, timestamps: [{text,start,end}] | null }。接口拿不到时间戳、
// 响应格式对不上、或接口报错时，自动回退普通合成（blob 照常有，timestamps 为 null），
// 上层再按字数比例切，播放顺序不会错。
function normalizeTimestamps(list){
  if (!Array.isArray(list) || !list.length) return null;
  const out = [];
  for (const it of list){
    if (!it || typeof it !== 'object') continue;
    const start = Number(it.start !== undefined ? it.start : (it.start_time !== undefined ? it.start_time : it.begin));
    const end = Number(it.end !== undefined ? it.end : (it.end_time !== undefined ? it.end_time : it.finish));
    if (!isFinite(start) || !isFinite(end)) continue;
    out.push({ text: String(it.text !== undefined ? it.text : (it.char !== undefined ? it.char : (it.word || ''))), start, end });
  }
  if (!out.length) return null;
  const maxEnd = Math.max(...out.map(x => x.end));
  if (maxEnd > 1000){ for (const x of out){ x.start /= 1000; x.end /= 1000; } } // 毫秒转秒
  out.sort((a, b) => a.start - b.start);
  return out;
}
function collectFromPayload(node, acc, depth = 0){
  if (!node || depth > 6) return;
  if (Array.isArray(node)){ for (const x of node) collectFromPayload(x, acc, depth + 1); return; }
  if (typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)){
    const key = k.toLowerCase();
    if (Array.isArray(v) && /timestamp|segment|alignment|timing/.test(key)){
      const norm = normalizeTimestamps(v); if (norm) acc.timestamps = acc.timestamps ? acc.timestamps.concat(norm) : norm;
    } else if (typeof v === 'string' && /audio|base64|chunk|data/.test(key) && v.length > 80 && /^[A-Za-z0-9+/=\s]+$/.test(v.slice(0, 200))){
      acc.audioParts.push(v);
    } else if (v && typeof v === 'object') collectFromPayload(v, acc, depth + 1);
  }
}
function base64PartsToBlob(parts, format){
  const bytes = [];
  for (const p of parts){
    const bin = atob(String(p).replace(/\s+/g, ''));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    bytes.push(arr);
  }
  const mime = format === 'wav' ? 'audio/wav' : (format === 'opus' ? 'audio/opus' : (format === 'flac' ? 'audio/flac' : 'audio/mpeg'));
  return new Blob(bytes, { type: mime });
}
async function synthesizeWithTimestamp(text, signal, voiceOpts = {}) {
  const s = getSettings();
  if (!s.apiKey) throw new Error('还没填 API Key：请到扩展设置里填 Fish Audio 的 API Key。');
  try {
    const res = await fetch(TIMESTAMP_API_URL, { method: 'POST', signal, headers: ttsHeaders(), body: JSON.stringify(buildTtsBody(text, voiceOpts)) });
    if (!res.ok) throw new Error(errorMessage(res.status));
    const ctype = String(res.headers.get('content-type') || '');
    if (/audio\//.test(ctype) && !/json|ndjson/.test(ctype)){
      return { blob: await res.blob(), timestamps: null }; // 只回了音频、没时间戳，走比例兜底
    }
    const raw = await res.text();
    const acc = { timestamps: null, audioParts: [] };
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')){
      try { collectFromPayload(JSON.parse(trimmed), acc); } catch(_){}
    }
    if (!acc.audioParts.length && !acc.timestamps){
      // NDJSON / 流式分行 JSON：逐行解析，音频块和时间戳可能分行到达
      for (const line of raw.split(/\r?\n/)){
        const t = line.trim().replace(/^data:\s*/, '');
        if (!t || t === '[DONE]') continue;
        try { collectFromPayload(JSON.parse(t), acc); } catch(_){}
      }
    }
    let blob = null;
    if (acc.audioParts.length) blob = base64PartsToBlob(acc.audioParts, s.format || 'mp3');
    if (acc.timestamps) acc.timestamps = normalizeTimestamps(acc.timestamps);
    if (!blob){
      // 有时间戳但没解析出音频：音频再用普通接口取一次，时间戳保留用来切
      blob = await synthesize(text, signal, voiceOpts);
    }
    return { blob, timestamps: acc.timestamps || null };
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    console.warn('[Fish Audio TTS] 带时间戳接口不可用，回退普通合成、按字数比例切：', e && e.message);
    return { blob: await synthesize(text, signal, voiceOpts), timestamps: null };
  }
}
// 旧播放路径（HTML Audio）：Web Audio 不可用时兜底顺序播放单个 blob
function playBlobLegacy(blob) {
  return new Promise((resolve, reject) => {
    stopAudio(false);
    lastBlob = blob;
    currentObjectUrl = URL.createObjectURL(blob);
    currentAudio = new Audio(currentObjectUrl);
    isPaused = false;
    currentAudio.onended = () => { isPaused=false; stopProgressTimer(); updateProgressDisplay(); resolve(); };
    currentAudio.onerror = () => { stopProgressTimer(); reject(new Error('音频播放失败')); };
    currentAudio.ontimeupdate = () => updateProgressDisplay();
    currentAudio.onloadedmetadata = () => updateProgressDisplay();
    startProgressTimer();
    currentAudio.play().catch(reject);
  });
}
// playBlob：单个 blob 也走交替队列引擎（一段），暂停/±10 秒逻辑统一
async function playBlob(blob, seq) {
  lastBlob = blob;
  if (!getAudioCtx()) return playBlobLegacy(blob);
  const buffer = await decodeBlobToBuffer(blob);
  await playQueueItems([{ buffer, start: 0, end: buffer.duration, type: 'narration', text: '' }], seq || speakSeq, null);
}
function stopAudio(clearQueue = true) {
  if (clearQueue) stopRequested = true;
  isPaused = false; stopProgressTimer();
  // v2.2.0：停交替队列（当前切段 + 待播切段一起停，并让 speak 的等待结束）
  try { finishQueue(); } catch(_){}
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(()=>{});
  if (currentAudio) { try { currentAudio.pause(); } catch (_) {} currentAudio = null; }
  try { updateProgressDisplay(); } catch (_) {}
  if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
}
async function speak(rawText, messageId = null) {
  const text = cleanText(rawText);
  if (!text) {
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
  cancelCurrent('新消息开始合成');
  const mySeq = speakSeq;
  stopRequested = false; isPlayingQueue = true; lastText = text;
  currentMessageId = messageId; currentRawText = rawText;
  const recPrev = messageId!=null ? (messageState.get(messageId)||{}) : {};
  if (messageId!=null) messageState.set(messageId, {...recPrev, state:'generating', rawText, text, blob: recPrev.blob||null});
  if (messageId!=null) ensureMsgIcon(messageId);
  toast('info', '正在生成语音…');
  const isStale = () => stopRequested || mySeq !== speakSeq;
  try {
    const plan = buildAlternatingPlan(text);
    // 超长兜底：拼完的正文/对话任一超过 Fish 10,000 字符上限时，退回旧的分段顺序播放
    if ((plan.narrationText && plan.narrationText.length > MAX_API_CHARS) || (plan.dialogueText && plan.dialogueText.length > MAX_API_CHARS)){
      await speakLegacyChunked(text, messageId, mySeq);
      return;
    }
    const needDialogue = plan.split && !!plan.dialogueText;
    const totalCalls = needDialogue ? 2 : 1;
    updateStatus('generating', { preview: preview30(text), messageId, label: needDialogue ? '正在合成（正文 + 对话，共 2 次）…' : '正在合成（1 次）…', detail: needDialogue ? '正在合成（正文 + 对话，共 2 次）…' : '正在合成（1 次）…' });
    setStatus(needDialogue ? '正在合成：正文一次、对话一次…' : '正在合成…');
    const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    if (controller){ activeSynthControllers.add(controller); currentAbort = controller; }
    const sig = controller ? controller.signal : undefined;
    const jobs = [];
    if (plan.narrationText) jobs.push(synthesizeWithTimestamp(plan.narrationText, sig, resolveVoiceForType('narration')).then(r => ({ kind: 'narration', ...r })));
    if (needDialogue) jobs.push(synthesizeWithTimestamp(plan.dialogueText, sig, resolveVoiceForType('dialogue')).then(r => ({ kind: 'dialogue', ...r })));
    const results = await Promise.all(jobs);
    if (controller) activeSynthControllers.delete(controller);
    if (isStale()) { console.log('[Fish Audio TTS] 合成已被新消息打断 seq=', mySeq); return; }
    const narrRes = results.find(r => r.kind === 'narration') || null;
    const dlgRes = results.find(r => r.kind === 'dialogue') || null;
    if (narrRes) lastBlob = narrRes.blob;
    if (messageId != null && narrRes) { const r = messageState.get(messageId) || {}; messageState.set(messageId, { ...r, blob: narrRes.blob, text, rawText }); }
    // Web Audio 不可用：退回按原文顺序逐段顺序播放整段 blob（只有一段时直接播）
    if (!getAudioCtx()){
      if (!plan.split){ if (narrRes) await playBlobLegacy(narrRes.blob); }
      else { console.warn('[Fish Audio TTS] Web Audio 不可用，无法切交替播，改为正文整段播完再播对话整段'); if (narrRes) await playBlobLegacy(narrRes.blob); if (dlgRes && !isStale()) await playBlobLegacy(dlgRes.blob); }
      if (!isStale()){ updateStatus('done', { preview: preview30(text), messageId }); toast('success', '播放完成'); setStatus('播放完成', 'ok'); }
      return;
    }
    // 解码两段长音频，按时间戳（或比例兜底）算每个小段的起止，再按原文顺序组交替队列
    let usedFallback = false;
    const buffers = {};
    const rangesByKind = {};
    if (narrRes){
      buffers.narration = await decodeBlobToBuffer(narrRes.blob);
      const rr = resolveSliceRanges(plan.narrationSlices, narrRes.timestamps, buffers.narration.duration);
      rangesByKind.narration = rr.ranges; if (rr.usedFallback && plan.narrationSlices.length) usedFallback = true;
    }
    if (dlgRes){
      buffers.dialogue = await decodeBlobToBuffer(dlgRes.blob);
      const rr = resolveSliceRanges(plan.dialogueSlices, dlgRes.timestamps, buffers.dialogue.duration);
      rangesByKind.dialogue = rr.ranges; if (rr.usedFallback && plan.dialogueSlices.length) usedFallback = true;
    }
    if (isStale()) return;
    const counters = { narration: 0, dialogue: 0 };
    const items = [];
    for (const slice of plan.ordered){
      const kind = slice.type === 'dialogue' ? 'dialogue' : 'narration';
      const i = counters[kind]++;
      const buf = buffers[kind]; const rg = rangesByKind[kind] && rangesByKind[kind][i];
      if (!buf || !rg) continue;
      items.push({ buffer: buf, start: rg.start, end: rg.end, type: kind, text: slice.text });
    }
    if (!items.length) throw new Error('音频切分失败：没有可播放的片段');
    const fallbackHint = '时间戳缺失，按字数比例切，可能有轻微偏差';
    if (usedFallback){
      toast('warning', fallbackHint);
      console.warn('[Fish Audio TTS] ' + fallbackHint);
    }
    const total = items.length;
    const onSlice = (idx) => {
      const it = items[idx]; if (!it) return;
      const label = `播放中（${typeLabel(it.type)} ${idx + 1}/${total}）` + (usedFallback ? ' · ' + fallbackHint : '');
      updateStatus('playing', { preview: preview30(text), messageId, label, detail: label });
      setStatus(label);
    };
    updateStatus('playing', { preview: preview30(text), messageId, label: `播放中（1/${total}）` + (usedFallback ? ' · ' + fallbackHint : ''), detail: `播放中（1/${total}）` });
    await playQueueItems(items, mySeq, onSlice);
    if (!isStale()){
      const doneLabel = usedFallback ? '播放完成 · ' + fallbackHint : '播放完成';
      updateStatus('done', { preview: preview30(text), messageId, label: doneLabel, detail: doneLabel });
      toast('success', '播放完成');
      setStatus(doneLabel, 'ok');
    } else if (mySeq === speakSeq && stopRequested) {
      updateStatus('idle', { preview: preview30(text), messageId: null });
    }
  } catch (e) {
    if (e && (e.name === 'AbortError')) { console.log('[Fish Audio TTS] 合成请求已取消（被新消息打断）'); return; }
    if (mySeq !== speakSeq) { console.log('[Fish Audio TTS] 旧队列失败已忽略（已被新消息取代）', e); return; }
    const reason = e.message || String(e);
    updateStatus('error', { error: reason, preview: preview30(text), messageId });
    setStatus(reason, 'error');
    toast('error', '生成失败：' + reason);
  } finally { if (mySeq === speakSeq) { isPlayingQueue = false; } }
}
// 超长消息兜底（拼段超过 10,000 字符上限时）：旧的分段合成 + 顺序播放，一段失败只报那一段
async function speakLegacyChunked(text, messageId, mySeq){
  const chunks = splitTextTyped(text);
  const total = chunks.length;
  const isStale = () => stopRequested || mySeq !== speakSeq;
  const failed = [];
  for (let idx = 0; idx < total; idx++){
    if (isStale()) break;
    updateStatus('generating', { preview: preview30(text), messageId, label: `正在合成（${idx + 1}/${total}）…`, detail: `正在合成（${idx + 1}/${total}）…` });
    try {
      const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      if (controller) activeSynthControllers.add(controller);
      const blob = await synthesize(chunks[idx].text, controller ? controller.signal : undefined, resolveVoiceForType(chunks[idx].type));
      if (controller) activeSynthControllers.delete(controller);
      if (isStale()) break;
      lastBlob = blob;
      updateStatus('playing', { preview: preview30(text), messageId, label: `播放中（${idx + 1}/${total}）`, detail: `播放中（${idx + 1}/${total}）` });
      await playBlob(blob, mySeq);
    } catch (e) {
      if ((e && e.name === 'AbortError') || isStale()) break;
      failed.push({ idx, reason: (e && e.message) || String(e), type: chunks[idx].type });
    }
  }
  if (!isStale()){
    if (failed.length){
      const f = failed[failed.length - 1];
      const t = `第 ${f.idx + 1}/${total} 段（${typeLabel(f.type)}段）合成失败：${f.reason}`;
      updateStatus('error', { error: t, preview: preview30(text), messageId }); setStatus(t, 'error');
    } else { updateStatus('done', { preview: preview30(text), messageId }); toast('success', '播放完成'); setStatus('播放完成', 'ok'); }
  }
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
  $('#fish_tts_split_voices').prop('checked', s.splitVoices !== false);
  $('#fish_tts_onomatopoeia_as_narration').prop('checked', s.onomatopoeiaAsNarration !== false);
  $('#fish_tts_custom_onomatopoeia').val(s.customOnomatopoeia || '');
  $('#fish_tts_narration_reference_id').val(s.narrationReferenceId || '');
  $('#fish_tts_dialogue_reference_id').val(s.dialogueReferenceId || '');
  $('#fish_tts_narration_speed').val(s.narrationSpeed == null ? 1 : s.narrationSpeed);
  $('#fish_tts_narration_speed_value').text(parseSpeed(s.narrationSpeed).toFixed(1));
  $('#fish_tts_dialogue_speed').val(s.dialogueSpeed == null ? 1 : s.dialogueSpeed);
  $('#fish_tts_dialogue_speed_value').text(parseSpeed(s.dialogueSpeed).toFixed(1));
  try { renderDualVoiceSelects(); } catch (_) {}
  $('#fish_tts_paid_warning').toggle(s.model === 's3-pro');
  try { renderVoiceUI(); } catch (_) {}
  try { updateProgressDisplay(); } catch (_) {}
}

function bindSettingsUI() {
  const { saveSettingsDebounced } = SillyTavern.getContext();
  const s = getSettings();
  const save = () => saveSettingsDebounced();
  $('#fish_tts_api_key').on('input', function () { s.apiKey = $(this).val(); save(); });
  $('#fish_tts_model').on('change', function () {
    s.model = $(this).val(); $('#fish_tts_paid_warning').toggle(s.model === 's3-pro'); save();
  });
  $('#fish_tts_reference_id').on('input', function () { s.referenceId = $(this).val(); save(); try{ renderFloatBar(); }catch(_){} });
  $('#fish_tts_format').on('change', function () { s.format = $(this).val(); save(); });
  $('#fish_tts_speed').on('input', function () {
    s.speed = Number($(this).val()); $('#fish_tts_speed_value').text(s.speed.toFixed(1)); save();
  });
  $('#fish_tts_autoplay').on('change', function () { s.autoplay = $(this).prop('checked'); save(); });
  $('#fish_tts_only_character').on('change', function () { s.onlyCharacter = $(this).prop('checked'); save(); });
  $('#fish_tts_auto_emotion').on('change', function () { s.autoEmotion = $(this).prop('checked'); save(); });
  $('#fish_tts_custom_strip_tags').on('input', function () { s.customStripTags = $(this).val(); save(); });
  $('#fish_tts_split_voices').on('change', function () { s.splitVoices = $(this).prop('checked'); save(); });
  $('#fish_tts_onomatopoeia_as_narration').on('change', function () { s.onomatopoeiaAsNarration = $(this).prop('checked'); save(); });
  $('#fish_tts_custom_onomatopoeia').on('input', function () { s.customOnomatopoeia = $(this).val(); save(); });
  $('#fish_tts_narration_voice').on('change', function () { s.narrationVoiceId = $(this).val(); save(); });
  $('#fish_tts_dialogue_voice').on('change', function () { s.dialogueVoiceId = $(this).val(); save(); });
  $('#fish_tts_narration_reference_id').on('input', function () { s.narrationReferenceId = $(this).val(); save(); });
  $('#fish_tts_dialogue_reference_id').on('input', function () { s.dialogueReferenceId = $(this).val(); save(); });
  $('#fish_tts_narration_speed').on('input', function () { s.narrationSpeed = Number($(this).val()); $('#fish_tts_narration_speed_value').text(parseSpeed(s.narrationSpeed).toFixed(1)); save(); });
  $('#fish_tts_dialogue_speed').on('input', function () { s.dialogueSpeed = Number($(this).val()); $('#fish_tts_dialogue_speed_value').text(parseSpeed(s.dialogueSpeed).toFixed(1)); save(); });
  $('#fish_tts_saved_voices').on('change', function () { const id=$(this).val(); if(id) applyVoice(id); });
  $('#fish_tts_save_voice_btn').on('click', () => saveCurrentVoice());
  $('#fish_tts_rename_voice_btn').on('click', () => renameSelectedVoice());
  $('#fish_tts_delete_voice_btn').on('click', () => deleteSelectedVoice());
  $('#fish_tts_pause_btn').on('click', () => pauseResume());
  $('#fish_tts_stop_gen_btn').on('click', () => stopGeneration());
  $('#fish_tts_manual_btn').on('click', () => manualGenerate());
  $('#fish_tts_back10_btn').on('click', () => seekBy(-10));
  $('#fish_tts_fwd10_btn').on('click', () => seekBy(10));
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
  ensureFloatBar();
  updateStatus('idle', { preview: '', messageId: null });
  renderFloatBar();
  console.log('[Fish Audio TTS] 已加载 v2.2.0');
});
