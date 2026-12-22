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
  if (!reduceMotion && preview.animate) preview.animate([{ transform: 'translateY(12px) rotate(2deg)', opacity: .65 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
}
async function updateLive(server) {
  const sequence = ++liveRequest;
  const status = document.getElementById('api-status');
  status.classList.remove('is-online', 'is-waking', 'is-offline');
  status.classList.add('is-waking');
  status.innerHTML = '<i></i> Checking API…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 70000);
  const year = new Date().getFullYear();
  try {
    const response = await fetch(`${server}/holidays?year=${year}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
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
      document.getElementById('hero-month').textContent = 'Live data unavailable';
      document.getElementById('hero-day').textContent = '—';
      document.getElementById('hero-weekday').textContent = 'Could not load holidays';
      document.getElementById('hero-name').textContent = 'Try again shortly';
      document.getElementById('hero-countdown').textContent = '';
    }
  } finally { clearTimeout(timer); }
  try {
    const health = await fetch(`${server}/health`, { signal: controller.signal });
    if (sequence === liveRequest) {
      status.classList.remove('is-waking');
      status.classList.add(health.ok ? 'is-online' : 'is-offline');
      status.innerHTML = `<i></i> ${health.ok ? 'API online' : 'API unreachable'}`;
    }
  } catch {
    if (sequence === liveRequest) {
      status.classList.remove('is-waking'); status.classList.add('is-offline');
      status.innerHTML = '<i></i> API unreachable';
    }
  } finally { clearTimeout(timer); }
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

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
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
if (!reduceMotion && 'IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('is-visible'); revealObserver.unobserve(entry.target); } }), { threshold: .12 });
  document.querySelectorAll('.section').forEach(section => {
    section.querySelectorAll(':scope > h2, :scope > .section-intro, :scope > .code, :scope > .endpoint-list, :scope > .response-layout, :scope > .server-panel, :scope > .swagger-card, :scope > .feature-grid').forEach((element, index) => {
      element.classList.add('reveal');
      element.style.transitionDelay = `${index * 70}ms`;
      revealObserver.observe(element);
    });
  });
}
