// =========================================================
// نافذة «؟ مساعدة»: تعليمات الأداة الحالية حسب دور الشخص، وبتقدر تنقّل لتعليمات باقي أدواته.
// المحتوى من help-content.js (نفس النص اللي بيقرأه المساعد الذكي).
// إذا «المساعد الذكي» (وحدة ai) بالباقة: تبويب «💬 اسأل المساعد» بيحكي مع دالة primeview-assistant (Cloudflare).
// =========================================================
import { esc, ROLE, sb } from '../core.js';
import { openModal, toolsFor } from './kit.js';
import { HELP, helpFor } from './help-content.js';
import { cleanEmoji } from '../../js/icons.js';

// **غامق** بس، والباقي نص عادي (آمن: بنهرّب أول)
const fmt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
const AI = 'ai';
// المساعد على Cloudflare Workers AI (worker/ بالمستودع)
const AI_URL = 'https://primeview-assistant.dailydosecafe.workers.dev';
const chatKey = (cafe) => `pv-ai-${cafe.id}`;
const loadChat = (cafe) => { try { return JSON.parse(sessionStorage.getItem(chatKey(cafe))) || []; } catch { return []; } };
const saveChat = (cafe, list) => sessionStorage.setItem(chatKey(cafe), JSON.stringify(list.slice(-30)));

export function openHelp(cafe, active) {
  const hasAI = !!cafe.modules?.ai;
  const tabs = [...(hasAI ? [AI] : []), ...toolsFor(cafe).map((t) => t.id).filter((id) => HELP[id]), 'home'];
  let cur = HELP[active] ? active : 'home';
  const tool = cur;
  let chat = loadChat(cafe), waiting = false, left = null;
  const md = openModal('؟ المساعدة والتعليمات', `
    <p class="muted" style="margin-bottom:10px">التعليمات حسب دورك: <b>${esc(ROLE[cafe.role] || '')}</b></p>
    <div class="filters help-tabs" role="tablist" data-help-tabs></div>
    <input class="input" type="search" data-help-q placeholder="ابحث في التعليمات…" aria-label="ابحث في التعليمات" style="margin:4px 0 12px">
    <div data-help-body></div>`, { wide: true });
  const B = (s) => md.body.querySelector(s);
  const title = (id) => (id === AI ? '💬 اسأل المساعد' : HELP[id].title);

  const paintChat = () => {
    const msgs = chat.map((m) => `<div class="ai-msg ${m.role === 'user' ? 'me' : 'bot'}${m.err ? ' err' : ''}">${fmt(m.text).replace(/\n/g, '<br>')}</div>`).join('');
    B('[data-help-body]').innerHTML = `
      <div class="ai-chat" data-ai-list aria-live="polite">
        ${msgs || `<p class="note">اسألني عن أي شيء في النظام («كيف أغلق الوردية؟») أو عن أرقام مقهاك («كم بعنا اليوم؟»)، وسأجيبك حسب صلاحياتك.</p>`}
        ${waiting ? '<div class="ai-msg bot ai-wait">جارٍ التفكير…</div>' : ''}
      </div>
      <form class="ai-form" data-ai-form>
        <textarea class="input" data-ai-q rows="2" maxlength="1500" placeholder="اكتب سؤالك…" aria-label="سؤالك للمساعد" ${waiting ? 'disabled' : ''}></textarea>
        <button class="btn btn-gold" type="submit" ${waiting ? 'disabled' : ''}>إرسال</button>
      </form>
      <p class="muted ai-foot">${left != null ? `بقي لك اليوم ${left} سؤال · ` : ''}${chat.length ? '<button class="linkish" type="button" data-ai-clear>محادثة جديدة</button>' : ''}</p>`;
    const list = B('[data-ai-list]'); list.scrollTop = list.scrollHeight;
    if (!waiting) B('[data-ai-q]').focus();
  };

  const paint = () => {
    const q = B('[data-help-q]').value.trim();
    B('[data-help-tabs]').innerHTML = tabs.map((id) => `<button class="btn btn-sm${id === cur && !q ? ' on' : ''}" type="button" role="tab" aria-selected="${id === cur}" data-h="${id}">${esc(title(id))}</button>`).join('');
    B('[data-help-q]').hidden = cur === AI && !q;
    if (cur === AI && !q) return paintChat();
    // بالبحث: منفتّش بكل التعليمات المسموحة
    const sets = (q ? tabs.filter((id) => id !== AI) : [cur]).map((id) => ({ id, h: helpFor(id, cafe.role) }));
    const html = sets.map(({ id, h }) => {
      const items = h.items.filter((i) => !q || `${i.q} ${i.steps.join(' ')}`.includes(q));
      if (!items.length) return '';
      return `${q ? `<h3 class="list-title">${esc(h.title)}</h3>` : `<p class="note" style="margin-bottom:12px">${fmt(h.intro)}</p>`}
        ${items.map((i, n) => `<details class="help-item"${!q && n === 0 ? ' open' : ''} data-tool="${id}"><summary>${fmt(i.q)}</summary>
          <ol>${i.steps.map((s) => `<li>${fmt(s)}</li>`).join('')}</ol></details>`).join('')}`;
    }).join('');
    B('[data-help-body]').innerHTML = html || '<p class="muted">لم نجد نتائج. جرّب كلمة أخرى.</p>';
  };

  async function ask(text) {
    chat.push({ role: 'user', text }); waiting = true; saveChat(cafe, chat); paintChat();
    const messages = chat.filter((m) => !m.err).map(({ role, text: t }) => ({ role, text: t }));
    let reply, err = false;
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error('سجّل الدخول من جديد.');
      const res = await fetch(AI_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cafe: cafe.id, tool, messages }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.reply) throw new Error(data?.error || 'المساعد غير متاح الآن. حاول بعد قليل.');
      reply = cleanEmoji(data.reply); left = data.left ?? left;
    } catch (e) { reply = e.message || 'حدث خطأ. حاول مرة أخرى.'; err = true; }
    waiting = false;
    chat.push({ role: 'assistant', text: reply, err }); saveChat(cafe, chat);
    if (md.root.isConnected && cur === AI) paintChat();
  }

  paint();
  md.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-h]');
    if (b) { cur = b.dataset.h; B('[data-help-q]').value = ''; paint(); return; }
    if (e.target.closest('[data-ai-clear]')) { chat = []; saveChat(cafe, chat); paintChat(); }
  });
  md.body.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-ai-form]')) return;
    e.preventDefault();
    const text = B('[data-ai-q]').value.trim();
    if (text && !waiting) ask(text);
  });
  md.body.addEventListener('keydown', (e) => {
    // Enter بيبعت، Shift+Enter سطر جديد
    if (e.target.matches('[data-ai-q]') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); }
  });
  B('[data-help-q]').addEventListener('input', paint);
  return md;
}
