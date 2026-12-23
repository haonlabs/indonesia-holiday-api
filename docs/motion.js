const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav-links');
menu.addEventListener('click', () => {
  const expanded = menu.getAttribute('aria-expanded') === 'true';
  menu.setAttribute('aria-expanded', String(!expanded));
  menu.setAttribute('aria-label', expanded ? 'Open navigation' : 'Close navigation');
  nav.classList.toggle('open', !expanded);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Open navigation');
    menu.focus();
  }
});
nav.addEventListener('click', event => {
  if (event.target.closest('a')) {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Open navigation');
  }
});
document.querySelectorAll('[data-copy]').forEach(button => button.addEventListener('click', async () => {
  const code = document.getElementById(button.dataset.copy).textContent;
  try {
    await navigator.clipboard.writeText(code);
    button.textContent = 'Copied';
    window.setTimeout(() => { button.textContent = 'Copy'; }, 1500);
  } catch {
    button.textContent = 'Copy unavailable';
  }
}));

const base = 'https://indonesia-holiday-api.onrender.com';
const SLOW_MS = 3000;
const HOLIDAYS_TIMEOUT_MS = 75000;
const HEALTH_TIMEOUT_MS = 20000;
let liveTimer = null;
const apiStatus = document.getElementById('api-status');
apiStatus.addEventListener('click', event => {
  if (event.target.closest('[data-status-retry]')) updateLive(document.documentElement.dataset.apiBase || base);
});
let liveRequest = 0;
let liveHolidays = [];
let holidayIndex = 0;
function showHoliday(item) {
  const date = new Date(`${item.date.slice(0,10)}T00:00:00`);
  const today = new Date(); today.setHours(0,0,0,0);
  document.getElementById('hero-month').textContent = date.toLocaleDateString('en-US', { month:'long', year:'numeric' });
  document.getElementById('hero-day').textContent = date.getDate();
  document.getElementById('hero-weekday').textContent = date.toLocaleDateString('en-US', { weekday:'long' });
  document.getElementById('hero-name').textContent = item.name;
  document.getElementById('hero-type').textContent = item.type === 'CUTI_BERSAMA' ? 'Cuti bersama' : 'Libur nasional';
  document.getElementById('hero-type').className = item.type === 'CUTI_BERSAMA' ? 'leave' : 'public';
  const days = Math.round((date-today)/86400000);
  document.getElementById('hero-countdown').textContent = days === 0 ? 'today' : `in ${days} ${days === 1 ? 'day' : 'days'}`;
}
function advanceHoliday() {
  if (!liveHolidays.length) return;
  holidayIndex = (holidayIndex + 1) % liveHolidays.length;
  showHoliday(liveHolidays[holidayIndex]);
  const preview = document.querySelector('.hero-card');
  if (preview.animate) preview.animate([{ transform: 'translateY(12px) rotate(2deg)', opacity: .65 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
}
async function updateLive(server) {
  const sequence = ++liveRequest;
  const status = apiStatus;
  const started = performance.now();
  let slow = false;
  let holidaysFailed = false;
  let holidaysStatus = 0;
  if (liveTimer) clearInterval(liveTimer);
  status.classList.remove('is-online', 'is-waking', 'is-offline');
  status.classList.add('is-waking');
  status.removeAttribute('title');
  status.innerHTML = '<i></i> Checking API…';
  const ticker = setInterval(() => {
    if (sequence !== liveRequest) { clearInterval(ticker); return; }
    const elapsed = performance.now() - started;
    if (elapsed < SLOW_MS) return;
    if (!slow) {
      slow = true;
      status.innerHTML = '<i></i> Waking up… <span class="api-status-secs" aria-hidden="true">0 s</span> <span class="api-status-limit">· ≤1 min</span>';
      status.title = 'The free server sleeps when idle. Waking it up may take up to about a minute.';
    }
    const secs = status.querySelector('.api-status-secs');
    if (secs) secs.textContent = `${Math.floor(elapsed / 1000)} s`;
  }, 250);
  liveTimer = ticker;
  const stopTicker = () => { clearInterval(ticker); if (liveTimer === ticker) liveTimer = null; };
  const settle = (cls, label) => {
    status.classList.remove('is-waking', 'is-online', 'is-offline');
    status.classList.add(cls);
    status.removeAttribute('title');
    status.innerHTML = `<i></i> ${label}${cls === 'is-online' ? '' : ' <button type="button" class="api-status-retry" data-status-retry>Retry</button>'}`;
  };
  const year = new Date().getFullYear();
  const holidaysController = new AbortController();
  const holidaysTimer = setTimeout(() => holidaysController.abort(), HOLIDAYS_TIMEOUT_MS);
  try {
    const response = await fetch(`${server}/holidays?year=${year}`, { signal: holidaysController.signal });
    if (!response.ok) {
      holidaysFailed = true;
      holidaysStatus = response.status;
      throw new Error(`HTTP ${response.status}`);
    }
    const result = await response.json();
    const holidays = Array.isArray(result) ? result : result.holidays || result.data || [];
    const today = new Date(); today.setHours(0,0,0,0);
    const upcoming = holidays.filter(item => new Date(`${item.date.slice(0,10)}T00:00:00`) >= today).sort((a,b)=>a.date.localeCompare(b.date));
    if (sequence !== liveRequest) return;
    liveHolidays = upcoming;
    holidayIndex = 0;
    if (liveHolidays.length) {
      showHoliday(liveHolidays[holidayIndex]);
    } else {
      document.getElementById('hero-month').textContent = `${year} holidays`;
      document.getElementById('hero-day').textContent = '—';
      document.getElementById('hero-weekday').textContent = 'No upcoming dates';
      document.getElementById('hero-name').textContent = 'Holiday data not published';
      document.getElementById('hero-type').textContent = 'Live data';
      document.getElementById('hero-countdown').textContent = '';
    }
  } catch {
    if (sequence === liveRequest) {
      holidaysFailed = true;
      document.getElementById('hero-month').textContent = 'Live data unavailable';
      document.getElementById('hero-day').textContent = '—';
      document.getElementById('hero-weekday').textContent = `Could not load holidays (${holidaysStatus ? `HTTP ${holidaysStatus}` : 'API unreachable'})`;
      document.getElementById('hero-name').textContent = 'Try again shortly';
      document.getElementById('hero-type').textContent = 'Live data';
      document.getElementById('hero-countdown').textContent = '';
    }
  } finally { clearTimeout(holidaysTimer); }
  const healthController = new AbortController();
  const healthTimer = setTimeout(() => healthController.abort(), HEALTH_TIMEOUT_MS);
  try {
    const health = await fetch(`${server}/health`, { signal: healthController.signal });
    if (sequence !== liveRequest) return;
    stopTicker();
    if (!health.ok) settle('is-offline', `API error · HTTP ${health.status}`);
    else if (holidaysStatus) settle('is-offline', `API error · HTTP ${holidaysStatus}`);
    else if (holidaysFailed) settle('is-offline', 'API unreachable');
    else settle('is-online', 'API online');
  } catch {
    if (sequence !== liveRequest) return;
    stopTicker();
    if (holidaysStatus) settle('is-offline', `API error · HTTP ${holidaysStatus}`);
    else settle('is-offline', 'API unreachable');
  } finally { clearTimeout(healthTimer); }
}
const input = document.getElementById('server-url');
const message = document.getElementById('server-message');
const radios = [...document.querySelectorAll('input[name="server"]')];
let swaggerLoaded = false;
let openApi;
const cleanUrl = value => value.trim().replace(/\/+$/, '');
function applyBase(value) {
  const next = cleanUrl(value) || base;
  document.documentElement.dataset.apiBase = next;
  document.dispatchEvent(new CustomEvent('apibasechange', { detail: { apiBase: next } }));
  localStorage.setItem('indonesia-holiday-api-server', next);
  message.textContent = `API server set to ${next}`;
  input.value = next;
  if (next === base) radios[0].checked = true;
  else if (next === 'http://localhost:3000') radios[1].checked = true;
  else radios[2].checked = true;
  if (swaggerLoaded) renderSwagger();
  updateLive(next);
}
function specWithServer() {
  const next = structuredClone(openApi);
  next.servers = [{ url: document.documentElement.dataset.apiBase || base, description: 'Selected API' }, ...next.servers.filter(server => server.url !== (document.documentElement.dataset.apiBase || base))];
  return next;
}
function renderSwagger() {
  document.getElementById('swagger-ui').replaceChildren();
  SwaggerUIBundle({ spec: specWithServer(), dom_id: '#swagger-ui', deepLinking: true, presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset], layout: 'StandaloneLayout', tryItOutEnabled: true, displayRequestDuration: true });
}
async function loadSwagger() {
  if (swaggerLoaded) return;
  const button = document.getElementById('load-swagger');
  button.disabled = true;
  button.textContent = 'Loading API docs…';
  try {
    const [specResponse] = await Promise.all([fetch('./openapi.json'), ...['https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js', 'https://unpkg.com/swagger-ui-dist@5/swagger-ui-standalone-preset.js'].map(src => new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = src; script.onload = resolve; script.onerror = reject; document.head.append(script); }))]);
    if (!specResponse.ok) throw new Error('OpenAPI document unavailable');
    openApi = await specResponse.json();
    swaggerLoaded = true;
    document.getElementById('swagger-placeholder').remove();
    renderSwagger();
  } catch {
    button.disabled = false;
    button.textContent = 'Retry loading API docs';
    message.textContent = 'Swagger could not load. Check your connection and retry.';
  }
}
input.value = localStorage.getItem('indonesia-holiday-api-server') || base;
const initial = input.value;
radios.forEach(radio => radio.addEventListener('change', () => { if (radio.value !== 'custom') input.value = radio.value; else input.focus(); }));
document.getElementById('apply-server').addEventListener('click', () => applyBase(input.value));
document.getElementById('load-swagger').addEventListener('click', loadSwagger);
const swaggerObserver = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { loadSwagger(); swaggerObserver.disconnect(); } }, { rootMargin: '200px' });
swaggerObserver.observe(document.getElementById('swagger'));
applyBase(initial);

document.getElementById('tear-next').addEventListener('click', advanceHoliday);
window.addEventListener('scroll', () => document.querySelector('.site-header').classList.toggle('has-scroll', window.scrollY > 4), { passive: true });
const heroCard = document.querySelector('.hero-card');
let swipeStart = null;
heroCard.addEventListener('pointerdown', event => { if (event.target.closest('button')) return; swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId }; });
heroCard.addEventListener('pointerup', event => {
  if (!swipeStart || swipeStart.id !== event.pointerId) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) advanceHoliday();
  swipeStart = null;
});
heroCard.addEventListener('pointercancel', () => { swipeStart = null; });
if ('IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('is-visible'); revealObserver.unobserve(entry.target); } }), { threshold: .12 });
  document.querySelectorAll('.section').forEach(section => {
    section.querySelectorAll(':scope > h2, :scope > .section-intro, :scope > .code, :scope > .endpoint-list, :scope > .response-layout, :scope > .server-panel, :scope > .swagger-card, :scope > .feature-grid').forEach((element, index) => {
      element.classList.add('reveal');
      element.style.transitionDelay = `${index * 70}ms`;
      revealObserver.observe(element);
    });
  });
}
