// Fish Audio TTS - SillyTavern Extension
// 角色回复自动调用 Fish Audio 合成语音并播放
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
};

let currentAudio = null;
let currentObjectUrl = null;
let lastBlob = null;
let lastText = '';
let isPlayingQueue = false;
let stopRequested = false;
const spokenKeys = new Set();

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
let text = replaceUserName(String(raw));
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

async function synthesize(text) {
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

function playBlob(blob) {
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

async function speak(rawText) {
  const text = cleanText(rawText);
  if (!text) return;
  if (isPlayingQueue) stopAudio(true);
  // 等上一队列退出
  await new Promise(r => setTimeout(r, 60));
  stopRequested = false; isPlayingQueue = true; lastText = text;
  try {
    const chunks = splitText(text);
    for (const chunk of chunks) {
      if (stopRequested) break;
      setStatus(`正在合成（${chunks.indexOf(chunk) + 1}/${chunks.length}）…`);
      const blob = await synthesize(chunk);
      if (stopRequested) break;
      setStatus('正在播放…');
      await playBlob(blob);
    }
    if (!stopRequested) setStatus('播放完成', 'ok');
  } catch (e) {
    setStatus(e.message || String(e), 'error');
    if (typeof toastr !== 'undefined') toastr.error(e.message || String(e), 'Fish Audio TTS');
  } finally { isPlayingQueue = false; }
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
  speak(msg.mes);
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
  $('#fish_tts_test_btn').on('click', () => speak('你好，我是 Fish Audio 语音测试。[excited] 很高兴认识你！'));
  $('#fish_tts_stop_btn').on('click', () => { stopAudio(true); setStatus('已停止播放'); });
  $('#fish_tts_replay_btn').on('click', async () => {
    if (lastBlob) { stopRequested = false; try { await playBlob(lastBlob); } catch (e) { setStatus(e.message, 'error'); } }
    else if (lastText) speak(lastText);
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
  console.log('[Fish Audio TTS] 已加载');
});
