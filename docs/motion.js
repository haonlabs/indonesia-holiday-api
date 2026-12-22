const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav-links');
menu.addEventListener('click', () => {
  const expanded = menu.getAttribute('aria-expanded') === 'true';
  menu.setAttribute('aria-expanded', String(!expanded));
  menu.setAttribute('aria-label', expanded ? 'Open navigation' : 'Close navigation');
  nav.classList.toggle('open', !expanded);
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
