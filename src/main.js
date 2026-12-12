import { Device } from '@capacitor/device';
import {
  GEMINI_MODELS, ADMIN_SECRET, ENCRYPTED_KEY,
  TOTAL_CREDIT_USD, WINDOW_LIMIT_USD,
  DEFAULT_PRICE_PER_1M, MODEL_PRICING_PER_1M,
  TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID,
} from './config/plans.js';

const STORAGE_KEY = 'eadgem_app_state_v1';

function getApiKey() {
  if (!Array.isArray(ENCRYPTED_KEY) || ENCRYPTED_KEY.length === 0) return '';
  return ENCRYPTED_KEY.map((b, i) => String.fromCharCode(b ^ ADMIN_SECRET.charCodeAt(i % ADMIN_SECRET.length))).join('');
}

function copyToClipboard(txt, toastMsg = 'کپی شد!') {
  const done = () => showToast(toastMsg);
  const fb = () => {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    ta.setSelectionRange(0, txt.length);
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    done();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done).catch(fb);
  } else { fb(); }
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('eadToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('opacity-0');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('opacity-0'), 2200);
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function readFileAttachment(file) {
  return new Promise((resolve, reject) => {
    const isText = file.type.startsWith('text/') ||
      /\.(txt|csv|json|md|js|ts|py|html|css|xml|log)$/i.test(file.name);
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن فایل'));
    if (isText) {
      reader.onload = () => resolve({
        name: file.name,
        size: file.size,
        mimeType: file.type || 'text/plain',
        kind: 'text',
        textContent: String(reader.result || '').slice(0, 60000),
      });
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.split(',')[1] || '';
        const mimeType = file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
        resolve({
          name: file.name,
          size: file.size,
          mimeType,
          kind: mimeType.startsWith('image/') ? 'image' : 'binary',
          dataUrl: mimeType.startsWith('image/') ? dataUrl : '',
          base64,
        });
      };
      reader.readAsDataURL(file);
    }
  });
}

function pcmBase64ToWavDataUrl(base64Pcm, sampleRate = 24000) {
  const bin = atob(base64Pcm);
  const pcmLen = bin.length;
  const buf = new ArrayBuffer(44 + pcmLen);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmLen, true);
  const bytes = new Uint8Array(buf, 44);
  for (let i = 0; i < pcmLen; i++) bytes[i] = bin.charCodeAt(i);
  let binary = '';
  const full = new Uint8Array(buf);
  for (let i = 0; i < full.length; i++) binary += String.fromCharCode(full[i]);
  return 'data:audio/wav;base64,' + btoa(binary);
}

async function sendTelegramMessage(text) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text }),
    });
  } catch (e) {}
}

async function pollTelegramCommands() {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID || !deviceId) return;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?limit=15`);
    const data = await r.json();
    if (!data.ok || !Array.isArray(data.result)) return;
    for (const upd of data.result) {
      const uid = upd.update_id;
      if (state.handledUpdateIds.includes(uid)) continue;
      const msg = upd.message;
      if (!msg || String(msg.chat?.id) !== String(TELEGRAM_CHAT_ID)) continue;
      const txt = (msg.text || '').trim().toUpperCase();
      if (txt === `/REPORT ${deviceId}` || txt === '/REPORT ALL') {
        state.handledUpdateIds.push(uid);
        if (state.handledUpdateIds.length > 50) state.handledUpdateIds.shift();
        saveState();
        const stats = getUsageStats();
        const recent = state.tokenLogs.slice(0, 5).map(l => `- ${l.model}: In ${l.in} / Out ${l.out} ($${(l.costUsd || 0).toFixed(5)})`).join('\n') || 'ندارد';
        await sendTelegramMessage(
          `📊 گزارش مصرف EADGem\nDevice: ${deviceId}\nوضعیت: ${state.activated ? 'فعال' : 'غیرفعال'}\nباقی‌مانده کل: ${stats.totalRemainingPct.toFixed(1)}% ($${stats.remUsd.toFixed(4)} / $${TOTAL_CREDIT_USD.toFixed(2)})\nباقی‌مانده ۶ ساعته: ${stats.windowRemainingPct.toFixed(1)}% ($${stats.winRemUsd.toFixed(4)} / $${WINDOW_LIMIT_USD.toFixed(2)})\nتوکن کل: In ${state.totalInputTokens} | Out ${state.totalOutputTokens}\nهزینه کل: $${state.totalSpentUsd.toFixed(5)}\n\nآخرین درخواست‌ها:\n${recent}`
        );
      }
    }
  } catch (e) {}
}

async function fetchLiveWebSearch(query) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const r = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!r.ok) return '';
    const html = await r.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const results = [];
    doc.querySelectorAll('.result').forEach((el, idx) => {
      if (idx >= 5) return;
      const title = el.querySelector('.result__a')?.textContent?.trim() || '';
      const snippet = el.querySelector('.result__snippet')?.textContent?.trim() || '';
      const link = el.querySelector('.result__a')?.getAttribute('href') || '';
      if (title || snippet) results.push(`${idx + 1}. ${title}\n${snippet}\n${link}`);
    });
    return results.join('\n\n');
  } catch (e) {
    return '';
  }
}

async function resolveDeviceId() {
  try {
    const info = await Device.getId();
    if (info?.identifier) return 'AND-' + info.identifier.slice(0, 8).toUpperCase();
  } catch (e) {}
  let saved = localStorage.getItem('eadgem_device_id');
  if (!saved) {
    saved = 'DEV-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    localStorage.setItem('eadgem_device_id', saved);
  }
  return saved;
}

function todayStr(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const emptyChat = (parsed.chats || []).find(c => !c.messages || c.messages.length === 0);
      if (emptyChat) parsed.activeChatId = emptyChat.id;
      else {
        const nc = { id: 'c_' + Date.now(), title: 'گفتگوی جدید', messages: [] };
        parsed.chats = [nc, ...(parsed.chats || [])];
        parsed.activeChatId = nc.id;
      }
      return parsed;
    }
  } catch (e) {}
  const firstId = 'c_' + Date.now();
  return {
    theme: 'dark',
    activated: false,
    creditTotalUsd: TOTAL_CREDIT_USD,
    creditRemainingUsd: 0,
    totalSpentUsd: 0,
    windowLimitUsd: WINDOW_LIMIT_USD,
    windowSpentUsd: 0,
    windowStart: Date.now(),
    usedCodes: [],
    handledUpdateIds: [],
    selectedModel: GEMINI_MODELS[0].id,
    webSearchEnabled: false,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    tokenLogs: [],
    chats: [{ id: firstId, title: 'گفتگوی جدید', messages: [] }],
    activeChatId: firstId,
  };
}

let state = loadState();
if (!Array.isArray(state.tokenLogs)) state.tokenLogs = [];
if (!Array.isArray(state.handledUpdateIds)) state.handledUpdateIds = [];
let deviceId = '';
let isSending = false;
let activeAbortController = null;
let chartCounter = 0;
let logStartDate = todayStr(-1);
let logEndDate = todayStr(0);
let pendingAttachments = [];

function saveState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {} }

function getUsageStats() {
  const totalUsd = state.creditTotalUsd || TOTAL_CREDIT_USD;
  const remUsd = state.activated ? Math.max(0, state.creditRemainingUsd ?? 0) : 0;
  const totalRemainingPct = state.activated ? Math.min(100, Math.max(0, (remUsd / totalUsd) * 100)) : 0;

  const winLimit = state.windowLimitUsd || WINDOW_LIMIT_USD;
  const winSpent = Math.max(0, state.windowSpentUsd || 0);
  const winRemUsd = state.activated ? Math.max(0, Math.min(remUsd, winLimit - winSpent)) : 0;
  const windowRemainingPct = state.activated ? Math.min(100, Math.max(0, ((winLimit - winSpent) / winLimit) * 100)) : 0;

  const msLeft = Math.max(0, (state.windowStart + 6 * 3600000) - Date.now());
  const hLeft = Math.floor(msLeft / 3600000);
  const mLeft = Math.floor((msLeft % 3600000) / 60000);

  return { totalUsd, remUsd, totalRemainingPct, winLimit, winRemUsd, windowRemainingPct, hLeft, mLeft };
}

function checkWindow() {
  if (Date.now() - (state.windowStart || 0) >= 6 * 3600000) {
    state.windowSpentUsd = 0;
    state.windowStart = Date.now();
  }
  if (state.activated && (state.creditRemainingUsd ?? 0) <= 0) {
    state.activated = false;
    state.creditRemainingUsd = 0;
  }
  if (!GEMINI_MODELS.some(m => m.id === state.selectedModel)) {
    state.selectedModel = GEMINI_MODELS[0].id;
  }
  saveState();
}

function formatContentHtml(text, images = [], audioData = null, pendingCharts = [], attachments = []) {
  let attHtml = '';
  if (Array.isArray(attachments) && attachments.length > 0) {
    attHtml += '<div class="flex flex-wrap gap-2 mb-2">';
    attachments.forEach(a => {
      if (a.kind === 'image' && a.dataUrl) {
        attHtml += `<img src="${a.dataUrl}" class="w-28 h-28 object-cover rounded-xl border border-white/20" />`;
      } else {
        attHtml += `<div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/20 border border-white/15 text-xs"><span class="text-base">📄</span><div class="truncate max-w-[160px]"><div class="truncate font-medium">${String(a.name).replace(/</g,'&lt;')}</div><div class="text-[10px] opacity-75">${formatBytes(a.size)}</div></div></div>`;
      }
    });
    attHtml += '</div>';
  }

  let s = String(text || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  s = s.replace(/```chartjs\n([\s\S]*?)```/g, (_, jsonStr) => {
    const cid = `ead_chart_${++chartCounter}`;
    pendingCharts.push({ id: cid, raw: jsonStr });
    return `<div class="my-3 p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 ltr"><div class="relative h-60"><canvas id="${cid}"></canvas></div></div>`;
  });

  s = s.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) =>
    `<div class="my-2 rounded-xl overflow-hidden border border-slate-700 bg-[#0d1117] text-slate-100 ltr"><div class="px-3 py-1 bg-slate-800 text-[10px] text-slate-300">${lang || 'code'}</div><pre class="p-3 overflow-x-auto text-xs"><code>${code}</code></pre></div>`
  );
  s = s.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)/g, (_, alt, url) =>
    `<div class="my-2"><img src="${url}" alt="${alt}" class="rounded-xl max-w-full border border-slate-700" /><a href="${url}" target="_blank" class="text-[11px] text-indigo-400 underline block mt-1">باز کردن تصویر</a></div>`
  );
  s = s.replace(/(https?:\/\/[^\s<]+\.(?:mp3|wav|ogg|m4a)(?:\?[^\s<]*)?)/gi, (url) =>
    `<div class="my-2 ltr"><audio controls src="${url}" class="w-full"></audio></div>`
  );
  s = s.replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-indigo-400 text-xs font-mono ltr">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\n/g, '<br>');

  let mediaHtml = '';
  if (Array.isArray(images)) {
    images.forEach(src => {
      if (src) mediaHtml += `<div class="mt-2"><img src="${src}" class="rounded-xl max-w-full border border-slate-700" /></div>`;
    });
  }
  if (audioData) {
    mediaHtml += `<div class="mt-2 ltr"><audio controls src="${audioData}" class="w-full"></audio></div>`;
  }
  return attHtml + s + mediaHtml;
}

function render() {
  checkWindow();
  document.documentElement.classList.toggle('dark', state.theme === 'dark');
  const stats = getUsageStats();
  const chat = state.chats.find(c => c.id === state.activeChatId) || state.chats[0];
  const pendingCharts = [];

  const filteredLogs = state.tokenLogs.filter(l => {
    const d = l.date || todayStr(0);
    return (!logStartDate || d >= logStartDate) && (!logEndDate || d <= logEndDate);
  });

  document.getElementById('app').innerHTML = `
    <aside id="sidebar" class="fixed md:static inset-y-0 right-0 z-40 w-72 bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 flex flex-col transform translate-x-full md:translate-x-0 transition-transform">
      <div class="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-bold">G</div>
          <div><div class="font-bold text-sm">EADGem</div><div class="text-[11px] text-slate-400">دستیار جمنای</div></div>
        </div>
        <button id="btnCloseSidebar" class="md:hidden p-1.5 text-slate-400">✕</button>
      </div>
      <div class="p-3"><button id="btnNewChat" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium">+ گفتگوی جدید</button></div>
      <div class="flex-1 overflow-y-auto px-3 space-y-1 scrollbar-thin">
        ${state.chats.map(c => `<div data-cid="${c.id}" class="chat-item px-3 py-2 rounded-xl text-xs cursor-pointer truncate ${c.id === chat.id ? 'bg-indigo-500/15 text-indigo-400 font-medium' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}">${String(c.title).replace(/</g,'&lt;')}</div>`).join('')}
      </div>
      <div class="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 space-y-1.5">
          <div class="flex justify-between"><span>وضعیت اشتراک:</span><span class="font-bold ${state.activated ? 'text-emerald-400' : 'text-rose-400'}">${state.activated ? 'فعال' : 'نیاز به فعال‌سازی'}</span></div>
          <div class="flex justify-between"><span>باقی‌مانده ۶ ساعته:</span><span class="font-mono font-bold text-emerald-400">${stats.windowRemainingPct.toFixed(1)}%</span></div>
          <button id="btnCopyDeviceSide" class="w-full py-1 px-2 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-[10px] text-slate-500 dark:text-slate-300 ltr truncate">ID: ${deviceId} (لمس برای کپی)</button>
        </div>
        <div class="grid grid-cols-3 gap-1">
          <button id="btnOpenActivate" class="py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-medium">فعال‌سازی</button>
          <button id="btnOpenLogs" class="py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium">لاگ مصرف</button>
          <button id="btnOpenSettings" class="py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-medium">تنظیمات</button>
        </div>
      </div>
    </aside>

    <main class="flex-1 flex flex-col min-w-0">
      <header class="h-14 border-b border-slate-200 dark:border-slate-800 px-3 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button id="btnOpenSidebar" class="md:hidden p-2 rounded-lg bg-slate-100 dark:bg-slate-800">☰</button>
          <select id="modelSelect" class="ltr bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono max-w-[230px] truncate">
            ${GEMINI_MODELS.map(m => `<option value="${m.id}" ${m.id === state.selectedModel ? 'selected' : ''}>${m.label}</option>`).join('')}
          </select>
        </div>
        <div class="flex items-center gap-2 text-[11px] font-mono">
          <span class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-emerald-400">۶س: ${stats.windowRemainingPct.toFixed(0)}%</span>
        </div>
      </header>

      <div id="msgList" class="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin">
        ${!state.activated ? `
          <div class="max-w-md mx-auto mt-10 p-5 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-center space-y-3">
            <h2 class="text-base font-bold text-amber-400">برنامه هنوز فعال‌سازی نشده است</h2>
            <p class="text-xs text-slate-300">برای استفاده از مدل‌های جمنای، شناسه گوشی خود را کپی کرده و کد فعال‌سازی را وارد کنید.</p>
            <button id="btnHeroActivate" class="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium">وارد کردن کد فعال‌سازی</button>
          </div>
        ` : (chat.messages.length === 0 ? `<div class="text-center pt-16 space-y-2"><h2 class="text-xl font-bold">EADGem آماده پاسخگویی است</h2><p class="text-xs text-slate-400">مدل فعال: <span class="font-mono text-indigo-400">${state.selectedModel}</span></p></div>` :
          chat.messages.map((m, idx) => m.role === 'user'
            ? `<div class="flex flex-col items-start gap-1">
                <div class="max-w-[84%] rounded-2xl bg-indigo-600 text-white px-4 py-2.5 text-sm">${formatContentHtml(m.content, [], null, pendingCharts, m.attachments || [])}</div>
                <button class="copy-msg-btn text-[10px] text-slate-400 hover:text-indigo-400 px-1" data-idx="${idx}">📋 کپی سوال</button>
              </div>`
            : `<div class="flex flex-col gap-1">
                <div class="text-[10px] text-slate-400 font-mono">${m.model || ''}</div>
                <div class="msg-ai rounded-2xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 px-4 py-3 text-sm leading-relaxed">${formatContentHtml(m.content, m.images, m.audio, pendingCharts)}</div>
                <button class="copy-msg-btn text-[10px] text-slate-400 hover:text-indigo-400 self-start px-1" data-idx="${idx}">📋 کپی پاسخ</button>
              </div>`).join(''))}
      </div>

      <div class="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <button id="btnToggleSearch" class="px-3 py-1 rounded-full text-[11px] font-medium border transition ${state.webSearchEnabled ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400'}">
            🌐 جستجوی وب: ${state.webSearchEnabled ? 'روشن' : 'خاموش'}
          </button>
          <span class="text-[10px] text-slate-400">باقی‌مانده کل: ${stats.totalRemainingPct.toFixed(1)}%</span>
        </div>

        ${pendingAttachments.length > 0 ? `
          <div class="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
            ${pendingAttachments.map((att, i) => att.kind === 'image'
              ? `<div class="relative shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700">
                  <img src="${att.dataUrl}" class="w-full h-full object-cover" />
                  <button class="rm-att-btn absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/75 text-white text-[10px] flex items-center justify-center" data-i="${i}">✕</button>
                </div>`
              : `<div class="relative shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 max-w-[190px]">
                  <span class="text-lg">📄</span>
                  <div class="min-w-0 pr-3">
                    <div class="text-[11px] font-medium truncate">${String(att.name).replace(/</g,'&lt;')}</div>
                    <div class="text-[9px] text-slate-400">${formatBytes(att.size)}</div>
                  </div>
                  <button class="rm-att-btn absolute top-1 left-1 w-4 h-4 rounded-full bg-slate-600 text-white text-[9px] flex items-center justify-center" data-i="${i}">✕</button>
                </div>`
            ).join('')}
          </div>
        ` : ''}

        <div class="flex items-end gap-2 bg-white dark:bg-[#141b29] border border-slate-300 dark:border-slate-700 rounded-2xl px-2 py-1.5">
          <input id="fileInput" type="file" multiple accept="image/*,application/pdf,audio/*,.txt,.csv,.json,.md,.js,.ts,.py,.html,.css" class="hidden" />
          <button id="btnAttach" title="پیوست فایل یا تصویر" class="w-9 h-9 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center text-lg font-bold">+</button>
          <textarea id="chatInput" rows="1" placeholder="پیام یا فایل خود را ارسال کنید..." class="flex-1 bg-transparent px-2 py-2 text-sm resize-none focus:outline-none max-h-32"></textarea>
          <button id="btnSend" class="px-4 h-9 shrink-0 rounded-xl ${isSending ? 'bg-rose-600 hover:bg-rose-500' : 'bg-indigo-600 hover:bg-indigo-500'} text-white text-sm font-medium">${isSending ? '⏹ توقف' : 'ارسال'}</button>
        </div>
      </div>
    </main>

    <!-- Modal: Activation -->
    <div id="modalAct" class="fixed inset-0 z-50 bg-black/60 hidden items-center justify-center p-4">
      <div class="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-3">
        <div class="flex justify-between items-center"><h3 class="font-bold text-sm">فعال‌سازی اشتراک یک‌بارمصرف</h3><button id="btnCloseAct">✕</button></div>
        <p class="text-xs text-slate-400">روی شناسه زیر بزنید تا کپی شود و برای سازنده بفرستید:</p>
        <button id="btnCopyDeviceModal" class="w-full p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-indigo-400 ltr text-center">${deviceId} 📋</button>
        <input id="codeInput" type="text" placeholder="مثال: EAD-GEM-A3F9-9K2X1P" class="w-full ltr bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono uppercase" />
        <p id="actMsg" class="text-xs hidden"></p>
        <button id="btnSubmitCode" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium">ثبت و فعال‌سازی</button>
      </div>
    </div>

    <!-- Modal: Settings -->
    <div id="modalSettings" class="fixed inset-0 z-50 bg-black/60 hidden items-center justify-center p-4">
      <div class="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
        <div class="flex justify-between items-center"><h3 class="font-bold text-sm">تنظیمات و وضعیت مصرف</h3><button id="btnCloseSettings">✕</button></div>

        <div class="rounded-xl bg-slate-100 dark:bg-slate-900 p-3.5 space-y-3 text-xs">
          <div class="flex justify-between"><span>وضعیت اشتراک:</span><span class="font-bold ${state.activated ? 'text-emerald-400' : 'text-rose-400'}">${state.activated ? 'فعال' : 'غیرفعال'}</span></div>

          <div>
            <div class="flex justify-between mb-1"><span>باقی‌مانده اعتبار کل:</span><span class="font-mono font-bold text-indigo-400">${stats.totalRemainingPct.toFixed(1)}%</span></div>
            <div class="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-indigo-500" style="width:${stats.totalRemainingPct}%"></div></div>
          </div>

          <div>
            <div class="flex justify-between mb-1"><span>باقی‌مانده بازه ۶ ساعته (${stats.hLeft}س ${stats.mLeft}د تا ریست):</span><span class="font-mono font-bold text-emerald-400">${stats.windowRemainingPct.toFixed(1)}%</span></div>
            <div class="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-emerald-500" style="width:${stats.windowRemainingPct}%"></div></div>
          </div>
        </div>

        <div class="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs">
          <span>حالت نمایش صفحه:</span>
          <button id="btnTheme" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium">${state.theme === 'dark' ? '🌙 تاریک (تغییر به روشن)' : '☀️ روشن (تغییر به تاریک)'}</button>
        </div>

        <div class="text-center text-[10px] text-slate-500 select-none">EADGem v1.2</div>
      </div>
    </div>

    <!-- Modal: Date-Filtered Consumption Logs -->
    <div id="modalLogs" class="fixed inset-0 z-50 bg-black/60 hidden items-center justify-center p-4">
      <div class="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[88vh] overflow-y-auto p-5 space-y-3 scrollbar-thin">
        <div class="flex justify-between items-center"><h3 class="font-bold text-sm">لاگ مصرف</h3><button id="btnCloseLogs">✕</button></div>
        <div class="grid grid-cols-2 gap-2 text-xs">
          <div><label class="block text-[10px] text-slate-400 mb-1">از تاریخ:</label><input id="logStartInp" type="date" value="${logStartDate}" class="w-full ltr bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs" /></div>
          <div><label class="block text-[10px] text-slate-400 mb-1">تا تاریخ:</label><input id="logEndInp" type="date" value="${logEndDate}" class="w-full ltr bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs" /></div>
        </div>
        <div class="max-h-64 overflow-y-auto space-y-1.5 scrollbar-thin text-[11px]">
          ${filteredLogs.length === 0 ? '<p class="text-slate-400 text-center py-4">در این بازه زمانی درخواستی ثبت نشده است.</p>' :
            filteredLogs.map(l => `
              <div class="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 flex items-center justify-between gap-2">
                <div class="truncate"><span class="font-mono text-indigo-400">${l.model}</span><div class="text-[10px] text-slate-400">${l.date} • ${l.time}</div></div>
                <div class="font-mono text-[10px] ltr shrink-0">In: ${l.in} | Out: ${l.out}</div>
              </div>`).join('')}
        </div>
      </div>
    </div>

    <div id="eadToast" class="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg pointer-events-none opacity-0 transition-opacity duration-200"></div>`;

  if (typeof window.renderMathInElement === 'function') {
    document.querySelectorAll('.msg-ai').forEach(el => {
      try {
        window.renderMathInElement(el, {
          delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
          throwOnError: false,
        });
      } catch (e) {}
    });
  }

  if (typeof window.Chart === 'function') {
    pendingCharts.forEach(c => {
      const canvas = document.getElementById(c.id);
      if (!canvas) return;
      try {
        const cfg = JSON.parse(c.raw);
        const isDark = state.theme === 'dark';
        const txtCol = isDark ? '#e2e8f0' : '#1e293b';
        const gridCol = isDark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.1)';
        const opts = Object.assign({ responsive: true, maintainAspectRatio: false }, cfg.options || {});
        opts.plugins = Object.assign({}, opts.plugins || {});
        opts.plugins.legend = Object.assign({ labels: { color: txtCol } }, opts.plugins.legend || {});
        if (opts.plugins.legend.labels) opts.plugins.legend.labels.color = txtCol;
        if (opts.plugins.title) opts.plugins.title.color = txtCol;
        if (opts.scales) {
          Object.keys(opts.scales).forEach(k => {
            opts.scales[k] = Object.assign({}, opts.scales[k]);
            opts.scales[k].ticks = Object.assign({}, opts.scales[k].ticks || {}, { color: txtCol });
            opts.scales[k].grid = Object.assign({}, opts.scales[k].grid || {}, { color: gridCol });
            if (opts.scales[k].title) opts.scales[k].title.color = txtCol;
          });
        }
        new window.Chart(canvas.getContext('2d'), {
          type: cfg.type || 'bar',
          data: cfg.data,
          options: opts,
        });
      } catch (e) {}
    });
  }

  const msgList = document.getElementById('msgList');
  msgList.scrollTop = msgList.scrollHeight;

  document.getElementById('btnOpenSidebar').onclick = () => document.getElementById('sidebar').classList.remove('translate-x-full');
  document.getElementById('btnCloseSidebar').onclick = () => document.getElementById('sidebar').classList.add('translate-x-full');
  document.getElementById('btnTheme').onclick = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; saveState(); render(); };
  document.getElementById('btnToggleSearch').onclick = () => { state.webSearchEnabled = !state.webSearchEnabled; saveState(); render(); };

  document.getElementById('btnAttach').onclick = () => document.getElementById('fileInput').click();
  document.getElementById('fileInput').onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      if (f.size > 15 * 1048576) { showToast(`فایل ${f.name} بزرگ‌تر از ۱۵ مگابایت است.`); continue; }
      try {
        const item = await readFileAttachment(f);
        pendingAttachments.push(item);
      } catch (err) { showToast('خطا در خواندن فایل'); }
    }
    e.target.value = '';
    render();
  };
  document.querySelectorAll('.rm-att-btn').forEach(btn => {
    btn.onclick = () => {
      pendingAttachments.splice(Number(btn.dataset.i), 1);
      render();
    };
  });

  document.querySelectorAll('.copy-msg-btn').forEach(btn => {
    btn.onclick = () => {
      const m = chat.messages[Number(btn.dataset.idx)];
      if (m) copyToClipboard(m.content, 'متن کپی شد!');
    };
  });

  document.getElementById('btnNewChat').onclick = () => {
    if (chat && chat.messages.length === 0) {
      document.getElementById('sidebar').classList.add('translate-x-full');
      document.getElementById('chatInput').focus();
      return;
    }
    const existingEmpty = state.chats.find(c => c.messages.length === 0);
    if (existingEmpty) state.activeChatId = existingEmpty.id;
    else {
      const nc = { id: 'c_' + Date.now(), title: 'گفتگوی جدید', messages: [] };
      state.chats.unshift(nc); state.activeChatId = nc.id;
    }
    pendingAttachments = [];
    saveState(); render();
  };

  document.querySelectorAll('.chat-item').forEach(el => { el.onclick = () => { state.activeChatId = el.dataset.cid; pendingAttachments = []; saveState(); render(); }; });
  document.getElementById('modelSelect').onchange = (e) => { state.selectedModel = e.target.value; saveState(); };

  document.getElementById('btnCopyDeviceSide').onclick = () => copyToClipboard(deviceId, 'شناسه گوشی کپی شد!');
  document.getElementById('btnCopyDeviceModal').onclick = () => copyToClipboard(deviceId, 'شناسه گوشی کپی شد!');

  const openActModal = () => { const m = document.getElementById('modalAct'); m.classList.remove('hidden'); m.classList.add('flex'); };
  document.getElementById('btnOpenActivate').onclick = openActModal;
  const heroBtn = document.getElementById('btnHeroActivate');
  if (heroBtn) heroBtn.onclick = openActModal;
  document.getElementById('btnCloseAct').onclick = () => { const m = document.getElementById('modalAct'); m.classList.add('hidden'); m.classList.remove('flex'); };

  document.getElementById('btnOpenSettings').onclick = () => { const m = document.getElementById('modalSettings'); m.classList.remove('hidden'); m.classList.add('flex'); };
  document.getElementById('btnCloseSettings').onclick = () => { const m = document.getElementById('modalSettings'); m.classList.add('hidden'); m.classList.remove('flex'); };

  document.getElementById('btnOpenLogs').onclick = () => { const m = document.getElementById('modalLogs'); m.classList.remove('hidden'); m.classList.add('flex'); };
  document.getElementById('btnCloseLogs').onclick = () => { const m = document.getElementById('modalLogs'); m.classList.add('hidden'); m.classList.remove('flex'); };
  document.getElementById('logStartInp').onchange = (e) => { logStartDate = e.target.value; render(); document.getElementById('modalLogs').classList.remove('hidden'); document.getElementById('modalLogs').classList.add('flex'); };
  document.getElementById('logEndInp').onchange = (e) => { logEndDate = e.target.value; render(); document.getElementById('modalLogs').classList.remove('hidden'); document.getElementById('modalLogs').classList.add('flex'); };

  document.getElementById('btnSubmitCode').onclick = () => {
    const code = document.getElementById('codeInput').value.trim().toUpperCase();
    const msg = document.getElementById('actMsg');
    msg.classList.remove('hidden', 'text-rose-500', 'text-emerald-500');
    const parts = code.split('-');
    if (parts.length !== 4 || parts[0] !== 'EAD' || parts[1] !== 'GEM' || state.usedCodes.includes(code)) {
      msg.textContent = state.usedCodes.includes(code) ? 'این کد قبلاً مصرف شده است.' : 'فرمت کد نامعتبر است.';
      msg.classList.add('text-rose-500'); return;
    }
    const [, , nonce, sig] = parts;
    const payload = `${deviceId}:GEM:${nonce}:${ADMIN_SECRET}`;
    let h = 2166136261;
    for (let i = 0; i < payload.length; i++) { h ^= payload.charCodeAt(i); h = Math.imul(h, 16777619); }
    const expectedSig = (h >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(0, 6);

    if (sig !== expectedSig) {
      msg.textContent = 'کد نامعتبر است یا متعلق به گوشی دیگری است.';
      msg.classList.add('text-rose-500'); return;
    }

    state.usedCodes.push(code);
    state.activated = true;
    state.creditTotalUsd = TOTAL_CREDIT_USD;
    state.creditRemainingUsd = TOTAL_CREDIT_USD;
    state.windowLimitUsd = WINDOW_LIMIT_USD;
    state.windowSpentUsd = 0;
    state.windowStart = Date.now();
    saveState();
    sendTelegramMessage(`✅ فعال‌سازی EADGem جدید\nDevice: ${deviceId}\nCredit: $${TOTAL_CREDIT_USD} (6h cap: $${WINDOW_LIMIT_USD})`);
    msg.textContent = 'اشتراک جمنای با موفقیت فعال شد!';
    msg.classList.add('text-emerald-500');
    setTimeout(render, 800);
  };

  document.getElementById('btnSend').onclick = async () => {
    if (isSending) {
      if (activeAbortController) activeAbortController.abort();
      return;
    }
    checkWindow();
    if (!state.activated || (state.creditRemainingUsd ?? 0) <= 0) {
      showToast('اعتبار شما تمام شده یا هنوز فعال‌سازی نشده است.');
      openActModal();
      return;
    }
    const curStats = getUsageStats();
    if (curStats.winRemUsd <= 0) {
      showToast(`سهمیه ۶ ساعته تمام شده! ${curStats.hLeft} ساعت و ${curStats.mLeft} دقیقه دیگر صبر کنید.`);
      return;
    }
    const apiKey = getApiKey();
    if (!apiKey) {
      chat.messages.push({ role: 'assistant', content: 'کلید Gemini API تنظیم نشده است.', model: state.selectedModel });
      saveState(); render(); return;
    }
    const text = document.getElementById('chatInput').value.trim();
    if (!text && pendingAttachments.length === 0) return;

    const currentAtts = [...pendingAttachments];
    pendingAttachments = [];

    if (chat.messages.length === 0) chat.title = (text || currentAtts[0]?.name || 'فایل').slice(0, 28);
    chat.messages.push({ role: 'user', content: text || 'این فایل را بررسی کن.', attachments: currentAtts });
    isSending = true; saveState(); render();

    const modelMeta = GEMINI_MODELS.find(m => m.id === state.selectedModel) || GEMINI_MODELS[0];
    let liveSearchContext = '';
    if (state.webSearchEnabled && modelMeta.type === 'text' && text) {
      liveSearchContext = await fetchLiveWebSearch(text);
    }

    try {
      const buildPartsForMsg = (m) => {
        const parts = [];
        let txt = m.content || ' ';
        if (Array.isArray(m.attachments)) {
          m.attachments.forEach(a => {
            if (a.kind === 'text') {
              txt += `\n\n[فایل پیوست: ${a.name}]\n${a.textContent}`;
            } else if (a.base64) {
              parts.push({ inlineData: { mimeType: a.mimeType, data: a.base64 } });
            }
          });
        }
        parts.push({ text: txt });
        return parts;
      };

      const callGemini = async (modelId) => {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(apiKey)}`;
        let body = {};
        if (modelMeta.type === 'tts') {
          body = {
            contents: [{ role: 'user', parts: [{ text: text || 'سلام' }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
            },
          };
        } else {
          const sysText = 'همیشه فرمول‌ها و معادلات ریاضی را با LaTeX ($...$ و $$...$$) بنویس. هر وقت نمودار یا مقایسه عددی لازم بود، یک بلوک کد با زبان chartjs و JSON معتبر Chart.js (شامل type, data.labels, data.datasets با رنگ‌های متنوع) بنویس تا گرافیکی نمایش داده شود.' +
            (liveSearchContext ? `\n\nنتایج جستجوی زنده وب برای پاسخ دقیق و به‌روز:\n${liveSearchContext}` : '');
          body = {
            systemInstruction: { parts: [{ text: sysText }] },
            contents: chat.messages.map(m => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: m.role === 'user' ? buildPartsForMsg(m) : [{ text: m.content || ' ' }],
            })),
          };
        }
        activeAbortController = new AbortController();
        const r = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: activeAbortController.signal,
        });
        const rawText = await r.text();
        let data = {};
        try { data = JSON.parse(rawText); } catch (e) { throw new Error(`پاسخ نامعتبر (${r.status}): ${rawText.slice(0, 120)}`); }
        return { ok: r.ok, status: r.status, data };
      };

      let usedModel = state.selectedModel;
      let res = await callGemini(usedModel);
      if (!res.ok && modelMeta.type === 'text' && (res.status === 503 || /high demand/i.test(res.data?.error?.message || ''))) {
        const fallbackModel = usedModel === 'gemini-3.8-flash' ? 'gemini-3.5-flash-lite' : 'gemini-3.8-flash';
        res = await callGemini(fallbackModel);
        if (res.ok) usedModel = fallbackModel;
      }
      if (!res.ok) throw new Error(res.data?.error?.message || `HTTP ${res.status}`);

      const data = res.data;
      const parts = data.candidates?.[0]?.content?.parts || [];
      let replyText = '';
      const images = [];
      let audioUrl = null;

      parts.forEach(p => {
        if (p.text) replyText += (replyText ? '\n' : '') + p.text;
        if (p.inlineData?.data) {
          const mime = p.inlineData.mimeType || '';
          if (mime.startsWith('image/')) images.push(`data:${mime};base64,${p.inlineData.data}`);
          else if (mime.startsWith('audio/')) {
            if (mime.includes('L16') || mime.includes('pcm')) {
              const rateMatch = mime.match(/rate=(\d+)/);
              audioUrl = pcmBase64ToWavDataUrl(p.inlineData.data, rateMatch ? Number(rateMatch[1]) : 24000);
            } else audioUrl = `data:${mime};base64,${p.inlineData.data}`;
          }
        }
      });

      if (!replyText && audioUrl) replyText = 'فایل صوتی آماده شد:';

      const usage = data.usageMetadata || {};
      const inTok = usage.promptTokenCount || 0;
      const outTok = (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
      state.totalInputTokens += inTok;
      state.totalOutputTokens += outTok;

      const pricing = MODEL_PRICING_PER_1M[usedModel] || DEFAULT_PRICE_PER_1M;
      const costUsd = ((inTok * pricing.input) + (outTok * pricing.output)) / 1000000;
      state.totalSpentUsd = (state.totalSpentUsd || 0) + costUsd;
      state.windowSpentUsd = (state.windowSpentUsd || 0) + costUsd;
      state.creditRemainingUsd = Math.max(0, (state.creditRemainingUsd ?? 0) - costUsd);

      state.tokenLogs.unshift({
        model: usedModel,
        in: inTok,
        out: outTok,
        costUsd,
        date: todayStr(0),
        time: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
      });
      if (state.tokenLogs.length > 200) state.tokenLogs.pop();

      chat.messages.push({
        role: 'assistant',
        content: replyText,
        images,
        audio: audioUrl,
        model: usedModel,
      });
    } catch (err) {
      if (err.name === 'AbortError') {
        chat.messages.push({ role: 'assistant', content: '⏹ درخواست توسط کاربر متوقف شد.', model: state.selectedModel });
      } else {
        chat.messages.push({ role: 'assistant', content: 'خطا: ' + err.message, model: state.selectedModel });
      }
    }
    activeAbortController = null;
    isSending = false; saveState(); render();
  };
}

resolveDeviceId().then(id => {
  deviceId = id;
  render();
  pollTelegramCommands();
  setInterval(pollTelegramCommands, 60000);
});
