// Fish Audio TTS - SillyTavern Extension v2.4.3
// v2.4.3: 修「生成好了点对话不触发播放，要点悬浮窗暂停再点播放才播放」和「生成好一条、点播放后，连续生成会暂停、不后台生」 — 两个修复：①点播不再打断后台生成：playSingleSegment / playMessageSegments 不再一进来就调那个会 abort 全部合成请求、把序号加一、把停止标志置上的全量取消，改成只停当前正在播的音频（stopPlaybackOnly：只结束当前播放队列和旧音频元素，不 abort 合成、不动 speakSeq、不置 stopRequested），speak() 的生成循环因此不会被点播打断，继续在后台一段接一段生成；新消息来了要打断旧生成时，speak() 开头调全量取消保持不变。点播自己用单独的 playbackSeq 互相取代，旧的点播循环会被新的点播顶掉，但不碰生成。②点对话播放先把音频上下文真正恢复再播：playQueueItems 播之前先 await ctx.resume()，等到 ctx.state 变成 running 再 start，播之前先确认能出声，不再 resume 没完成就 start 导致没声、要去点悬浮窗暂停/继续才出声；resume 后还是 suspended 时在状态区显示「浏览器拦住了音频，请再点一次对话」并把这次播放按失败处理，不假装播放完成。其余功能不变（v2.4.2 及更早全部保留）
// v2.4.2: 不要等，生成一段马上第二，第二好了第三，第三好了第四 — 生成和播放彻底分开：speak() 先一口气把整条消息的段全部生成完、再播，不再边播边等、也不再边播边预生成后面 1~2 段。生成阶段按顺序一根链子往下走：第一段调完 Fish、拿到音频马上调第二段，第二段好了马上调第三段，第三段好了马上调第四段，以此类推，中间不等待播放、不等待用户点击、不停顿、也不提前并发下一段；每段生成好马上存进这条消息的记录（messageState.segments）里。全部生成完才进播放阶段：开了「生成完不自动播放」（或带 pregen 标记的预生成）就显示「已生成，点击对话播放」、点对话直接播存好的；没开就把存好的段按顺序一段一段接着播，播放阶段不再调 Fish 生成。某段失败只跳过那段、马上生成下一段，失败原因仍留在状态区。其余功能不变（v2.4.1/v2.4.0 及更早全部保留）
// v2.4.1: 修「为什么要点对话才生成，不会自动、也不预先生成」 — 预生成不再被自动朗读开关卡住：只生成对话开着时收到角色消息照样预先生成（带 pregen 标记、生成完不自动播），打开只生成对话开关时立刻对最后一条角色消息预生成一次，点对话优先播存好的那段（详见 handleMessage / pregenerateLastDialogue）
// v2.4.0: 加个只生成对话，生成完不自动播放，点击对话才播 — 设置里加开关「只生成对话」（默认关）：打开后收到角色消息只挑对话部分生成、正文不生成不读，引号里少于 5 个字归正文的规则仍然有效、那种短引号不算对话不生成；再加开关「生成完不自动播放」（打开「只生成对话」时自动打开、也可以单独关）：打开后生成完先把每段音频按顺序存进这条消息的记录里、不自动播，状态区和悬浮窗显示「已生成，点击对话播放」，消息旁喇叭图标变成可播放的 ▶ 状态；播的时候点聊天消息里引号中的对话文字本身：消息渲染后把引号里的对话段包成可点击的文字（不改原文显示、不改引号），点哪段对话文字就播哪段已经生成好的音频，那段还没生成完就等它生成完再播、还没生成就先生成那一段再播，正文文字点了没反应；喇叭图标和悬浮窗「▶ 播对话」按钮保留作兜底（整条按顺序播）；关掉「只生成对话」恢复原行为：正文对话都生成、自动播放。其余功能不变：按交替次数生成、引号里少于 5 个字归正文、多音声保存切换、常驻可收起悬浮窗、暂停/停止/手动生成/±10 秒、user 换人设名、自动识别情绪、去掉思维链、生成一开始就显示正在生成、Key 为空直接报错
// v2.3.1: 修「怎么不生成了、一直空闲、手动生成也是」 — speak() 一进门就立即 updateStatus('generating')，不再等第一段预生成完成、也不再只在缓存没命中时才改状态，生成全程都显示正在生成；没填 API Key 时不进预生成，直接在状态区和浮动条显示「生成失败：还没填 API Key」并弹提示（重新装插件后 Key 可能被清空，要重新去设置里粘贴）；清理后正文为空（只有思维链）显示「已跳过」、分段结果 0 段显示「分段失败：正文为空」，都不再静默返回留空闲；合成失败保留最后一段的失败原因（401/402/429/422/网络失败等）在状态区、浮动条显示「生成失败：原因」，不再回到空闲。手动生成一开始先弹「正在找最后一条角色消息…」。其余功能不变：按交替次数生成、引号里少于 5 个字归正文、多音声保存切换、常驻可收起悬浮窗、暂停/停止/手动生成/±10 秒、user 换人设名、自动识别情绪、去掉思维链
// v2.3.0: 还是交替生成吧 — 取消 v2.2.0 的正文一次、对话一次、播时按时间戳切交替播，回到按交替次数生成：整条消息按正文/对话类型换段，正文变对话、对话变正文就换一段，每一段单独调一次 Fish（普通接口 POST /v1/tts）、用那一段自己的音声/速度合成，按原文顺序一段一段接着播；交替 2 次就 2 次、交替 5 次就 5 次；不再调带时间戳接口、不再按时间戳切音频；没设正文对话分开时整条只生成一次；取消 800 字切块不变，只有整段超过 Fish 10,000 字符上限才按上限兜底切；边播边预生成保留（第一段播时后台提前生成后面 1~2 段，并发最多 2 个）
// v2.2.0: （已被 v2.3.0 取消）正文一次、对话一次、播时按时间戳切交替播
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
  onlyDialogue: false,
  noAutoplay: false,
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
let playbackSeq = 0; // v2.4.3: 播放专用序号，只用于点播之间互相取代，不碰生成序号 speakSeq
let currentAbort = null;
// ---- v1.6.0 预生成：在途合成请求的 AbortController 集合 + 预生成缓存（打断时统一取消/清空） ----
let activeSynthControllers = new Set();
let prefetchCache = new Map();
let currentMessageId = null;
let currentRawText = '';
let floatHideTimer = null;
const STATUS_LABELS = { idle: '空闲', generating: '正在生成语音…', playing: '播放中', paused: '已暂停', error: '生成失败', done: '已完成', skipped: '已跳过：只有思维链，无正文可读', ready: '已生成，点击对话播放', nodialogue: '已跳过：没有对话可生成' };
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
    +'<button type="button" class="fish-tts-float-btn" data-act="playdialogue" title="播放当前这条已生成好的对话">▶ 播对话</button>'
    +'</span>'
    +'<button type="button" class="fish-tts-float-collapse" title="收起悬浮窗">−</button>';
  el.querySelector('.fish-tts-float-collapse').addEventListener('click',(ev)=>{ ev.stopPropagation(); setFloatCollapsed(true, el); renderFloatBar(); });
  el.querySelectorAll('.fish-tts-float-btn').forEach(btn=>{
    btn.addEventListener('click',(ev)=>{ ev.stopPropagation(); const act=btn.dataset.act;
      if(act==='pause') pauseResume();
      else if(act==='stopgen') stopGeneration();
      else if(act==='manual') manualGenerate();
      else if(act==='playdialogue') playDialogue();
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
  else if(currentStatus.status==='ready'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='▶'; txt.textContent=currentStatus.detail||'已生成，点击对话播放'; }
  else if(currentStatus.status==='nodialogue'){ el.classList.add('fish-tts-float-show'); icon.innerHTML='⊘'; txt.textContent='没有对话可生成，正文已跳过'; }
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
  else if(state==='ready') btn.innerHTML='▶';
  else if(state==='nodialogue') btn.innerHTML='⊘';
  else btn.innerHTML='🔊';
  btn.title= state==='error' ? '生成失败，点击重试' : state==='generating' ? '正在生成语音，点击停止' : state==='ready' ? '对话已生成，点击播放对话' : state==='nodialogue' ? '没有对话可生成（只生成对话已打开）' : state==='skipped' ? '已跳过：只有思维链，无正文可读' : '点击重播';
}
async function onMsgIconClick(messageId){
  const rec=messageState.get(messageId);
  const st=rec?rec.state:'';
  if(st==='generating'||st==='playing'){ cancelCurrent('用户点击消息图标停止'); return; }
  // v2.4.0：已经生成好的段（只生成对话时存的是对话段）点一下就按顺序播，不重新生成
  if(rec && Array.isArray(rec.segments) && rec.segments.length && st!=='error'){ await playMessageSegments(messageId); return; }
  if(rec && rec.blob && st!=='error'){ try{ stopRequested=false; await playBlob(rec.blob, speakSeq); }catch(e){ updateStatus('error',{error:e.message||String(e),messageId}); } return; }
  // 还没生成：先生成、生成完直接播（点击本身就是要听，不受「生成完不自动播放」限制）
  const raw= (rec&&rec.rawText) || '';
  if(raw) speak(raw, messageId, { forcePlay: true });
  else {
    try{ const ctx=SillyTavern.getContext(); const m=ctx.chat && ctx.chat[messageId]; if(m&&m.mes) speak(m.mes, messageId, { forcePlay: true }); }catch(_){}
  }
}
// v2.4.0：把一条消息存好的段按顺序一段一段播（对话有多段交替时依次播）
async function playMessageSegments(messageId){
  const rec=messageState.get(messageId);
  if(!rec || !Array.isArray(rec.segments) || !rec.segments.length) return false;
  const segs=rec.segments.filter(sg=>sg && sg.blob);
  if(!segs.length) return false;
  stopPlaybackOnly('点击播放已生成音频');
  const mySeq=speakSeq; const myPlaybackSeq=playbackSeq; isPaused=false;
  currentMessageId=messageId; currentRawText=rec.rawText||currentRawText;
  const total=segs.length;
  try{
    for(let idx=0; idx<total; idx++){
      if(myPlaybackSeq!==playbackSeq || mySeq!==speakSeq) break;
      const sg=segs[idx];
      const playLabel= total>1 ? `播放中（${typeLabel(sg.type)} ${idx+1}/${total}）` : '播放中';
      updateStatus('playing',{preview:preview30(rec.text||''),messageId,label:playLabel,detail:playLabel});
      setStatus(playLabel);
      await playBlob(sg.blob, mySeq);
    }
    if(myPlaybackSeq===playbackSeq && mySeq===speakSeq){
      updateStatus('done',{preview:preview30(rec.text||''),messageId});
      setStatus('播放完成','ok');
    }
    return true;
  }catch(e){
    if(mySeq===speakSeq) updateStatus('error',{error:(e&&e.message)||String(e),messageId});
    return false;
  }
}
// ---- v2.4.0 点击对话文字播放：点哪段对话文字，播哪段 ----
// 做法：消息渲染后，把 .mes_text 里引号中的对话段包一层可点击 span
// （只包一层，不改原文显示、不改引号，样式只有一条虚线下划线提示可点）；
// 引号里少于 5 个字的按既有规则不算对话、不包；正文文字不包、点了没反应。
function findStoredDialogueSegment(messageId, quoteText){
  const rec = messageState.get(messageId);
  if (!rec || !Array.isArray(rec.segments)) return null;
  const nq = onomatopoeiaCore(quoteText);
  if (!nq) return null;
  return rec.segments.find(sg => { const ns = onomatopoeiaCore((sg && sg.text) || ''); return !!ns && (ns === nq || ns.includes(nq) || nq.includes(ns)); }) || null;
}
function markDialogueSpanPlaying(messageId, quoteText){
  try {
    const mes = findMessageEl(messageId); if (!mes) return;
    mes.querySelectorAll('.fish-tts-dialogue-click').forEach(sp => {
      let q = '';
      try { q = decodeURIComponent(sp.dataset.quoteEnc || ''); } catch (_) {}
      sp.classList.toggle('fish-tts-dialogue-playing', !!quoteText && q === String(quoteText));
    });
  } catch (_) {}
}
async function playSingleSegment(messageId, seg, quoteText){
  stopPlaybackOnly('点击对话文字播放');
  const mySeq = speakSeq; const myPlaybackSeq = playbackSeq; isPaused = false;
  currentMessageId = messageId;
  const rec = messageState.get(messageId) || {};
  const label = '播放中（对话）';
  updateStatus('playing', { preview: preview30(rec.text || seg.text || ''), messageId, label, detail: label });
  setStatus(label);
  markDialogueSpanPlaying(messageId, quoteText || seg.text);
  try { await playBlob(seg.blob, mySeq); } catch (e) { markDialogueSpanPlaying(messageId, null); if (mySeq === speakSeq && myPlaybackSeq === playbackSeq) updateStatus('error', { error: (e && e.message) || String(e), messageId }); return; }
  markDialogueSpanPlaying(messageId, null);
  if (myPlaybackSeq === playbackSeq && mySeq === speakSeq) { updateStatus('done', { preview: preview30(rec.text || seg.text || ''), messageId }); setStatus('播放完成', 'ok'); }
}
async function playDialogueQuote(messageId, quoteText){
  const q = String(quoteText || '').trim();
  if (!q) return;
  // 1) v2.4.1：这段已经预先生成好（存在 messageState 里）：直接播这一段，
  // 不重新调接口、不用等生成。只有真的还没生成过，才走下面现生成那一段。
  let seg = findStoredDialogueSegment(messageId, q);
  if (seg) { await playSingleSegment(messageId, seg, q); return; }
  // 2) 整条正在生成中：等它生成完，再播这一段（不另起请求、不打断）
  const rec0 = messageState.get(messageId);
  if (rec0 && rec0.state === 'generating') {
    toast('info', '这段对话还在生成，生成完就播');
    for (let i = 0; i < 200; i++) {
      await new Promise(r => setTimeout(r, 300));
      const r = messageState.get(messageId);
      if (!r) break;
      seg = findStoredDialogueSegment(messageId, q);
      if (seg && r.state !== 'generating') { await playSingleSegment(messageId, seg, q); return; }
      if (r.state === 'error') { toast('error', '生成失败：' + (currentStatus.error || '请看状态区')); return; }
      if (r.state !== 'generating' && !seg) break;
    }
    seg = findStoredDialogueSegment(messageId, q);
    if (seg) { await playSingleSegment(messageId, seg, q); return; }
  }
  // 3) 还没生成：只生成这一段对话，生成完再播（点击就是要听，不受不自动播放限制）
  let apiKeyNow = '';
  try { apiKeyNow = String(getSettings().apiKey || '').trim(); } catch (_) {}
  if (!apiKeyNow) {
    const reason = '还没填 API Key：请到扩展设置里粘贴 Fish Audio 的 API Key。重新装插件后 Key 可能被清空，要重新去设置里粘贴。';
    updateStatus('error', { error: reason, preview: preview30(q), messageId });
    toast('error', '生成失败：' + reason);
    return;
  }
  updateStatus('generating', { preview: preview30(q), messageId, label: '正在生成这段对话…', detail: '正在生成这段对话…' });
  try {
    const blob = await synthesize(q, undefined, resolveVoiceForType('dialogue'));
    const rec = messageState.get(messageId) || {};
    const segs = Array.isArray(rec.segments) ? [...rec.segments] : [];
    const newSeg = { type: 'dialogue', text: q, blob };
    const dup = segs.findIndex(sg => onomatopoeiaCore((sg && sg.text) || '') === onomatopoeiaCore(q));
    if (dup >= 0) segs[dup] = newSeg; else segs.push(newSeg);
    messageState.set(messageId, { ...rec, state: 'ready', segments: segs, blob: rec.blob || blob, rawText: rec.rawText || '', text: rec.text || q });
    await playSingleSegment(messageId, newSeg, q);
  } catch (e) {
    const reason = (e && e.message) || String(e);
    updateStatus('error', { error: reason, preview: preview30(q), messageId });
    toast('error', '生成失败：' + reason);
  }
}
function wrapDialogueQuotes(messageId, retry = 0){
  try {
    if (messageId == null) return;
    try { const ctx0 = SillyTavern.getContext(); const m0 = ctx0 && ctx0.chat && ctx0.chat[messageId]; if (m0 && m0.is_user) return; } catch (_) {}
    const mes = findMessageEl(messageId);
    if (!mes) { if (retry < 5) setTimeout(() => wrapDialogueQuotes(messageId, retry + 1), 300 * (retry + 1)); return; }
    const host = mes.querySelector('.mes_text') || mes.querySelector('.mes_block') || mes;
    if (!host || (host.querySelector && host.querySelector('.fish-tts-dialogue-click'))) return;
    const walker = document.createTreeWalker(host, (window.NodeFilter ? window.NodeFilter.SHOW_TEXT : 4));
    const nodes = []; let nd; while ((nd = walker.nextNode())) nodes.push(nd);
    const re = /(“[^”\n]*”|「[^」\n]*」|『[^』\n]*』)/g;
    for (const node of nodes) {
      const parent = node.parentNode; if (!parent) continue;
      if (parent.closest && parent.closest('code,pre,a,.fish-tts-dialogue-click,.fish-tts-msg-btn')) continue;
      const text = node.nodeValue || '';
      if (!/[“「『]/.test(text)) continue;
      re.lastIndex = 0;
      let match; let last = 0; let frag = null;
      while ((match = re.exec(text)) !== null) {
        const inner = match[0].slice(1, -1);
        if (!isDialogueQuote(inner)) continue;
        if (!frag) frag = document.createDocumentFragment();
        if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
        const sp = document.createElement('span');
        sp.className = 'fish-tts-dialogue-click';
        sp.textContent = match[0];
        sp.title = '点击播放这段对话';
        sp.dataset.mesid = String(messageId);
        try { sp.dataset.quoteEnc = encodeURIComponent(inner); } catch (_) {}
        sp.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); playDialogueQuote(messageId, inner); });
        frag.appendChild(sp);
        last = match.index + match[0].length;
      }
      if (frag) {
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        parent.replaceChild(frag, node);
      }
    }
  } catch (e) { console.warn('[Fish Audio TTS] 对话文字可点击处理失败', e); }
}
// v2.4.0：悬浮窗 / 设置面板的「▶ 播对话」：播当前这条已生成好的对话；
// 还没有任何已生成的，就拿最后一条角色消息先生成、生成完再播。
async function playDialogue(){
  let target=null;
  if(currentMessageId!=null){ const r=messageState.get(currentMessageId); if(r && Array.isArray(r.segments) && r.segments.length) target=currentMessageId; }
  if(target==null){ for(const [k,v] of messageState){ if(v && Array.isArray(v.segments) && v.segments.length) target=k; } }
  if(target!=null){ await playMessageSegments(target); return; }
  toast('info','还没有已生成的对话，正在生成…');
  try{
    const ctx=SillyTavern.getContext(); const chat=ctx&&ctx.chat;
    if(!chat||!chat.length){ toast('warning','还没有聊天消息可生成'); return; }
    for(let i=chat.length-1;i>=0;i--){
      const m=chat[i];
      if(m && m.mes && !m.is_user && !m.is_system){ speak(m.mes, i, { forcePlay: true }); return; }
    }
    toast('warning','没有找到角色消息');
  }catch(e){ toast('error','播对话失败：'+((e&&e.message)||String(e))); }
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
    if(badge){ badge.textContent=label; badge.className='fish-tts-badge fish-tts-badge-'+status; }
    const stEl=document.querySelector('#fish_tts_status');
    if(stEl){ stEl.textContent= status==='error'? ('生成失败：'+currentStatus.error) : label; stEl.className='fish-tts-status '+(status==='error'?'error':(status==='done'||status==='ready')?'ok':''); }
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
    else if(status==='ready') setMsgIconState(opts.messageId,'ready');
    else if(status==='nodialogue') setMsgIconState(opts.messageId,'nodialogue');
    else if(status==='skipped') setMsgIconState(opts.messageId,'skipped');
  }
}
function cancelCurrent(reason){
  speakSeq++; playbackSeq++; playQueueToken++; stopRequested=true; isPaused=false;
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
// v2.4.3: 只停当前正在播的音频，不打断后台生成。
// 和全量取消的区别：不 abort 任何正在合成的请求、不动 speakSeq、不置
// stopRequested、不清预生成缓存；只用 playbackSeq 让旧的点播循环自己退出，
// 再结束当前播放队列、停掉旧的 HTML 音频元素。speak() 的生成循环看的是
// speakSeq / stopRequested，这两个都没动，所以它会继续一段接一段生成。
function stopPlaybackOnly(reason){
  playbackSeq++; playQueueToken++;
  try { finishQueue(); } catch(_){}
  if (currentAudio) { try { currentAudio.pause(); } catch(_){} currentAudio = null; }
  if (currentObjectUrl) { try { URL.revokeObjectURL(currentObjectUrl); } catch(_){} currentObjectUrl = null; }
  isPaused = false; stopProgressTimer();
  try { updateProgressDisplay(); } catch(_){}
  console.log('[Fish Audio TTS] 只停止当前播放（不打断后台生成）', reason||'');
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
// ==== 播放队列引擎（Web Audio）：一次播一段的音频（v2.3.0 起每段单独
// 生成、单独播，播完一段 speak 再送下一段）。暂停 = 暂停当前段；
// ±10 秒在当前段内前后跳。====
let audioCtx = null;
let playQueue = []; // [{buffer, start, end, type, text, globalStart, duration}]
let queueIndex = -1;
let currentSource = null;
let queueStartedAtCtx = 0; // 当前切段开始播放时的 ctx.currentTime
let queueTotalDuration = 0;
let queueResolve = null;
let queueSeq = -1;
let queueOnSliceStart = null;
let playQueueToken = 0; // v2.4.3: 播放队列代次，等待 resume 期间被顶掉的旧队列不再回来抢播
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
async function playQueueItems(items, seq, onSliceStart){
  const ctx = getAudioCtx();
  if (!ctx || !items || !items.length) return;
  const myQueueToken = ++playQueueToken;
  stopCurrentSource();
  let g = 0;
  playQueue = items.map(it => { const d = Math.max(0, it.end - it.start); const o = { ...it, duration: d, globalStart: g }; g += d; return o; }).filter(it => it.duration > 0.03);
  queueTotalDuration = g; queueSeq = seq; queueOnSliceStart = onSliceStart || null;
  isPaused = false;
  // v2.4.3: 播之前先把音频上下文真正恢复再播 — 等 resume 完成、状态变成
  // running 才 start。旧写法只调一下 resume 不等它完成就马上 start，上下文
  // 还在 suspended 时播了也没声、进度也不走，非要点悬浮窗暂停/继续再 resume
  // 一次才出声。现在播之前先确认能出声。
  if (ctx.state !== 'running') {
    try { await ctx.resume(); } catch(_){}
    for (let i = 0; i < 10 && ctx.state !== 'running' && myQueueToken === playQueueToken; i++) {
      await new Promise(r => setTimeout(r, 20));
    }
  }
  if (myQueueToken !== playQueueToken) return; // 等待期间已被新的播放/停止顶掉，旧队列不再出声
  if (ctx.state !== 'running') {
    const blockedMsg = '浏览器拦住了音频，请再点一次对话';
    try { finishQueue(); } catch(_){}
    setStatus(blockedMsg, 'error');
    updateStatus('error', { error: blockedMsg, messageId: currentMessageId });
    toast('warning', blockedMsg);
    throw new Error(blockedMsg);
  }
  return new Promise((resolve) => {
    queueResolve = resolve;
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
  // 队列播放中，暂停 = 暂停当前段（挂起整个 AudioContext，位置不走）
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
  // 在当前段的时间轴上前后跳 10 秒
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
  // v2.3.1：点手动生成先立刻给反馈，不要点了没反应、状态还停在空闲
  toast('info','正在找最后一条角色消息…');
  try{
    const ctx=SillyTavern.getContext(); const chat=ctx&&ctx.chat;
    if(!chat||!chat.length){ toast('warning','还没有聊天消息可生成'); return; }
    for(let i=chat.length-1;i>=0;i--){
      const m=chat[i];
      if(m && m.mes && !m.is_user && !m.is_system){ speak(m.mes, i); return; }
    }
    toast('warning','没有找到角色消息');
  }catch(e){
    const reason='手动生成失败：'+(e.message||String(e));
    try{ updateStatus('error',{error:reason,messageId:null}); }catch(_){}
    toast('error',reason);
  }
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
const rawSentences = text.match(/[^。！？!?；;\n]+[。！？!?；;\n]?/g) || [text];
// 单句本身就超过上限时先按上限硬切，保证每块都不超过 maxLen
const sentences = [];
for (const s of rawSentences) {
  if (s.length <= maxLen) { sentences.push(s); continue; }
  for (let i = 0; i < s.length; i += maxLen) sentences.push(s.slice(i, i + maxLen));
}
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
// ---- v1.8.0 合并 / v2.1.0 取消 800 字切块 / v2.3.0 恢复按此分段交替生成：连续同类型合并成一段，每段单独生成 ----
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
// v2.4.0：只生成对话用的分段 — 不管正文/对话分开开关、也不管两组音声是否一样，
// 都先按引号把对话挑出来：引号里少于 5 个字先改判正文（不算对话、不生成），
// 连续对话合并成一段，超过 10,000 字符才兜底切。正文段全部丢掉、不生成不读。
function splitDialogueOnly(text){
  const whole = String(text || '');
  if (!whole.trim()) return [];
  const parts = reclassifyOnomatopoeia(splitByDialogue(whole));
  const groups = mergeConsecutiveSameType(parts).filter(g => g.type === 'dialogue');
  const out = [];
  for (const group of groups) {
    if (group.text.length <= MAX_API_CHARS) out.push({ text: group.text, type: 'dialogue' });
    else for (const chunk of splitText(group.text, MAX_API_CHARS)) out.push({ text: chunk, type: 'dialogue' });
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

// ---- v2.3.0 交替生成：按正文/对话交替次数逐段生成 ----
// 取消 v2.2.0 的「正文一次、对话一次、播时按时间戳切交替播」：
// 不再把全部正文拼成一段、全部对话拼成一段，不再调带时间戳的接口，
// 也不再按时间戳或字数比例切音频。
// 回到按交替次数生成（splitTextTyped 的分段）：整条消息按正文/对话类型
// 换段，正文变对话、对话变正文就换一段，每一段单独调一次普通接口
// POST /v1/tts、用那一段自己的音声/速度合成，再按原文顺序一段一段
// 接着播；交替 2 次就生成 2 次，交替 5 次就生成 5 次。
// 没设正文对话分开时整条只生成一次；不按 800 字切块，只有整段超过
// Fish 10,000 字符上限才按上限兜底切。边播边预生成保留：第一段播的
// 时候后台提前生成后面 1~2 段（并发最多 2 个），段间不用等。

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
  if (!s.apiKey || !String(s.apiKey).trim()) throw new Error('还没填 API Key：请到扩展设置里粘贴 Fish Audio 的 API Key。重新装插件后 Key 可能被清空，要重新去设置里粘贴。');
  // 注意：s3-pro-free 不要带 latency 参数，这里全程不传 latency
  const res = await fetch(API_URL, { method: 'POST', signal, headers: ttsHeaders(), body: JSON.stringify(buildTtsBody(text, voiceOpts)) });
  if (!res.ok) throw new Error(errorMessage(res.status));
  return await res.blob();
}
// 旧播放路径（HTML Audio）：Web Audio 不可用时兜底播放单个 blob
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
// playBlob：单个段的 blob 走播放队列引擎（一段），暂停/±10 秒逻辑统一
async function playBlob(blob, seq) {
  lastBlob = blob;
  if (!getAudioCtx()) return playBlobLegacy(blob);
  const buffer = await decodeBlobToBuffer(blob);
  await playQueueItems([{ buffer, start: 0, end: buffer.duration, type: 'narration', text: '' }], seq || speakSeq, null);
}
function stopAudio(clearQueue = true) {
  if (clearQueue) stopRequested = true;
  isPaused = false; stopProgressTimer();
  // 停当前段的播放队列，并让 speak 的等待结束
  try { finishQueue(); } catch(_){}
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(()=>{});
  if (currentAudio) { try { currentAudio.pause(); } catch (_) {} currentAudio = null; }
  try { updateProgressDisplay(); } catch (_) {}
  if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
}
async function speak(rawText, messageId = null, options = {}) {
  // v2.3.1：一进 speak() 就立刻显示正在生成，不要等第一段预生成完成才改状态。
  // 旧做法第一段先 startPrefetch 再进循环，循环里只有缓存没命中才改状态，
  // 预生成那段时间状态一直停在空闲，看着像没生成。
  updateStatus('generating', { preview: preview30(String(rawText || '')), messageId, label: '正在生成语音…', detail: '正在生成语音…' });
  const text = cleanText(rawText);
  if (!text) {
    // v2.3.1：清理后正文为空（只有思维链）一律显示已跳过，不再静默留空闲
    if (messageId != null) {
      const prev = messageState.get(messageId) || {};
      messageState.set(messageId, { ...prev, state: 'skipped', rawText, text: '' });
    }
    updateStatus('skipped', { preview: '', messageId });
    setStatus('已跳过：只有思维链，无正文可读');
    console.log('[Fish Audio TTS] 已跳过：只有思维链，无正文可读');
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
    // v2.3.1：正式开始前再确认一次状态是正在生成（cancelCurrent 不改状态，这里兜住）
    updateStatus('generating', { preview: preview30(text), messageId, label: '正在生成语音…', detail: '正在生成语音…' });
    // v2.3.1：没填 API Key 不进预生成，直接报错给用户看。
    // 重新装插件后设置里的 Key 可能被清空，这是最常见的「一直空闲、不生成」。
    let apiKeyNow = '';
    try { apiKeyNow = String(getSettings().apiKey || '').trim(); } catch (_) {}
    if (!apiKeyNow) {
      throw new Error('还没填 API Key：请到扩展设置里粘贴 Fish Audio 的 API Key。重新装插件后 Key 可能被清空，要重新去设置里粘贴。');
    }
    // v2.4.0：只生成对话 / 生成完不自动播放
    let onlyDlg = false; let deferPlayback = false;
    try { const st240 = getSettings(); onlyDlg = !!st240.onlyDialogue; deferPlayback = (!!st240.noAutoplay || !!(options && options.pregen)) && !(options && options.forcePlay); } catch (_) {}
    // v2.3.0：按交替次数分段 — 没设分开时只有一段；设了分开时正文/对话
    // 类型变了才换一段；不按字数切块，超过 10,000 字符才兜底切。
    // v2.4.0：开了「只生成对话」就换成只挑对话的分段，正文不生成不读。
    const segments = onlyDlg ? splitDialogueOnly(text) : splitTextTyped(text);
    const total = segments.length;
    if (onlyDlg && !total) {
      const ndMsg = '已跳过：这条没有对话（只生成对话已打开，正文不读）';
      if (messageId != null) { const rn = messageState.get(messageId) || {}; messageState.set(messageId, { ...rn, state: 'nodialogue', rawText, text, segments: [] }); }
      updateStatus('nodialogue', { preview: preview30(text), messageId, label: ndMsg, detail: ndMsg });
      setStatus(ndMsg);
      console.log('[Fish Audio TTS] ' + ndMsg);
      isPlayingQueue = false;
      return;
    }
    if (!total) {
      // v2.3.1：0 段不再静默 return（旧写法状态会停在空闲/上一条），明确报分段失败
      const segErr = '分段失败：正文为空';
      if (messageId != null) { const r0 = messageState.get(messageId) || {}; messageState.set(messageId, { ...r0, state: 'error', rawText, text }); }
      updateStatus('error', { error: segErr, preview: preview30(text), messageId });
      setStatus(segErr, 'error');
      toast('error', '生成失败：' + segErr);
      return;
    }
    // v2.4.2：生成和播放分开 — 先一口气把整条的段全部生成完、再播。
    // 生成阶段按顺序一根链子往下走：第一段调完 Fish、拿到音频马上调第二段，
    // 第二段好了马上调第三段，第三段好了马上调第四段，以此类推；
    // 中间不等待播放、不等待用户点击、不停顿，也不提前并发下一段；
    // 每段生成好马上存进这条消息的记录里。播放阶段只播存好的段、不再生成。
    const generatedSegments = [];
    const failed = [];
    let synthDone = 0;
    for (let idx = 0; idx < total; idx++) {
      if (isStale()) break;
      const seg = segments[idx];
      const genLabel = total > 1 ? `正在生成${onlyDlg ? '对话' : '语音'}（${idx + 1}/${total}）…` : '正在生成语音…';
      updateStatus('generating', { preview: preview30(text), messageId, label: genLabel, detail: genLabel });
      setStatus(genLabel);
      const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      if (controller) activeSynthControllers.add(controller);
      let blob = null; let segError = null;
      try {
        blob = await synthesize(seg.text, controller ? controller.signal : undefined, resolveVoiceForType(seg.type));
      } catch (e) { segError = e; }
      finally { if (controller) activeSynthControllers.delete(controller); }
      if (isStale()) break;
      if (segError || !blob) {
        const e = segError || new Error('合成失败');
        if ((e && e.name === 'AbortError') || isStale()) break;
        failed.push({ idx, reason: (e && e.message) || String(e), type: seg.type });
        continue;
      }
      synthDone++;
      lastBlob = blob;
      generatedSegments.push({ idx, type: seg.type, text: seg.text, blob });
      if (messageId != null) { const r = messageState.get(messageId) || {}; messageState.set(messageId, { ...r, state: 'generating', blob: (generatedSegments.length === 1 ? blob : (r.blob || blob)), text, rawText, segments: [...generatedSegments] }); }
    }
    // ---- 播放阶段：全部生成完才开始，后面不再调 Fish ----
    if (!isStale()){
      if (failed.length && !generatedSegments.length){
        const f = failed[failed.length - 1];
        const t = `第 ${f.idx + 1}/${total} 段（${typeLabel(f.type)}段）合成失败：${f.reason}`;
        if (messageId != null) { const rf = messageState.get(messageId) || {}; messageState.set(messageId, { ...rf, state: 'error', rawText, text }); }
        updateStatus('error', { error: t, preview: preview30(text), messageId }); setStatus(t, 'error');
        toast('error', '生成失败：' + t);
      } else if (deferPlayback) {
        const readyMsg = onlyDlg ? '已生成，点击对话播放' : '已生成，点击播放';
        if (messageId != null) { const rr = messageState.get(messageId) || {}; messageState.set(messageId, { ...rr, state: 'ready', rawText, text, segments: [...generatedSegments] }); }
        updateStatus('ready', { preview: preview30(text), messageId, label: readyMsg, detail: readyMsg });
        setStatus(readyMsg, 'ok');
        toast('success', readyMsg);
        if (failed.length) { const f = failed[failed.length - 1]; console.warn('[Fish Audio TTS] 部分段合成失败（已生成段仍可点播）：第 ' + (f.idx + 1) + '/' + total + ' 段：' + f.reason); }
      } else if (generatedSegments.length) {
        for (const gseg of generatedSegments) {
          if (isStale()) break;
          const playLabel = total > 1
            ? `播放中（${typeLabel(gseg.type)} ${gseg.idx + 1}/${total}）` + (synthDone < total ? ` · 已合成 ${synthDone}/${total}` : '')
            : '播放中';
          updateStatus('playing', { preview: preview30(text), messageId, label: playLabel, detail: playLabel });
          setStatus(playLabel);
          await playBlob(gseg.blob, mySeq);
        }
        if (!isStale()) {
          if (failed.length){
            const f = failed[failed.length - 1];
            const t = `第 ${f.idx + 1}/${total} 段（${typeLabel(f.type)}段）合成失败：${f.reason}`;
            if (messageId != null) { const rf = messageState.get(messageId) || {}; messageState.set(messageId, { ...rf, state: 'error', rawText, text }); }
            updateStatus('error', { error: t, preview: preview30(text), messageId }); setStatus(t, 'error');
            toast('error', '生成失败：' + t);
          } else { updateStatus('done', { preview: preview30(text), messageId }); toast('success', '播放完成'); setStatus('播放完成', 'ok'); }
        }
      }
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

// ---- 事件：角色回复自动朗读 ----
function handleMessage(messageId) {
  const s = getSettings();
  // v2.4.1：预生成不再被「自动朗读」开关卡住。
  // 以前一进来就 if (!s.autoplay) return：自动朗读一关就根本不生成，
  // 对话只能等用户点文字时才现生成、现等。
  // 现在：自动朗读关了、但「只生成对话」开着，照样调 speak() 预先生成对话，
  // 只是带 pregen 标记、生成完不自动播，点对话时直接播存好的那段。
  // autoplay 只决定生成完自动不自动播，不决定生不生成。
  const pregenOnly = !s.autoplay && !!s.onlyDialogue;
  if (!s.autoplay && !s.onlyDialogue) return;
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
  speak(msg.mes, messageId, pregenOnly ? { pregen: true } : {});
}

// v2.4.1：打开「只生成对话」开关时，立刻对聊天里最后一条角色消息
// 预先生成一次对话，不用等下一条新消息才开始。
// 那条已经生成过（存着段）或正在生成/播放就不重复生成。
function pregenerateLastDialogue() {
  try {
    const ctx = SillyTavern.getContext();
    const chat = ctx && ctx.chat;
    if (!chat || !chat.length) return;
    for (let i = chat.length - 1; i >= 0; i--) {
      const m = chat[i];
      if (!m || !m.mes || m.is_user || m.is_system) continue;
      const rec = messageState.get(i);
      if (rec && Array.isArray(rec.segments) && rec.segments.length) return;
      if (rec && (rec.state === 'generating' || rec.state === 'playing' || rec.state === 'ready')) return;
      const key = `${i}:${m.mes.slice(0, 120)}`;
      if (spokenKeys.has(key)) return;
      spokenKeys.add(key);
      if (spokenKeys.size > 100) spokenKeys.delete(spokenKeys.values().next().value);
      speak(m.mes, i, { pregen: true });
      return;
    }
  } catch (e) { console.warn('[Fish Audio TTS] 打开只生成对话时预生成最后一条失败', e); }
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
    // v2.4.0：渲染完把这条消息里的对话文字包成可点击的，点对话文字播那一段
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, (id) => { handleMessage(id); wrapDialogueQuotes(id); });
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
  $('#fish_tts_only_dialogue').prop('checked', !!s.onlyDialogue);
  $('#fish_tts_no_autoplay').prop('checked', !!s.noAutoplay);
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
  $('#fish_tts_only_dialogue').on('change', function () { s.onlyDialogue = $(this).prop('checked'); if (s.onlyDialogue && !s.noAutoplay) { s.noAutoplay = true; $('#fish_tts_no_autoplay').prop('checked', true); } save(); if (s.onlyDialogue) pregenerateLastDialogue(); });
  $('#fish_tts_no_autoplay').on('change', function () { s.noAutoplay = $(this).prop('checked'); save(); });
  $('#fish_tts_play_dialogue_btn').on('click', () => playDialogue());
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
  $('#fish_tts_test_btn').on('click', () => speak('你好，我是 Fish Audio 语音测试。[excited] 很高兴认识你！', null, { forcePlay: true }));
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
  // v2.4.0：已加载的历史消息也把对话文字包成可点击的
  setTimeout(() => { try { const c = SillyTavern.getContext(); if (c && Array.isArray(c.chat)) c.chat.forEach((m, i) => { if (m && !m.is_user) wrapDialogueQuotes(i); }); } catch (_) {} }, 1200);
  updateStatus('idle', { preview: '', messageId: null });
  renderFloatBar();
  console.log('[Fish Audio TTS] 已加载 v2.4.3');
});
