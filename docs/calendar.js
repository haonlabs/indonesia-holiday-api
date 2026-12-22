const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export function monthGrid(year, month) {
  const first = new Date(year, month, 1), start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
}
export function localDate(value) { const [y, m, d] = value.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }

const root = typeof document === 'undefined' ? null : document.querySelector('#calendar');
if (root) {
  let cursor = new Date(), type = '', selected = '', rows = [], status = 'loading', error = '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const apiBase = () => document.documentElement.dataset.apiBase || 'https://indonesia-holiday-api.onrender.com';
  const dateKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  function render() {
    const year = cursor.getFullYear(), month = cursor.getMonth(), days = monthGrid(year, month), filtered = rows.filter(x => !type || x.type === type);
    const byDate = new Map(filtered.map(x => [esc(x.date).slice(0,10), x]));
    const upcoming = filtered.filter(x => localDate(x.date) >= new Date(new Date().setHours(0,0,0,0))).slice(0,5);
    root.innerHTML = `<section class="holiday-calendar" aria-label="Holiday calendar">
      <header class="cal-head"><div><h2>Holiday calendar</h2><p>Explore Indonesia’s public holidays and shared leave.</p></div><div class="cal-nav"><button data-step="-1" aria-label="Previous month">‹</button><strong>${MONTHS[month]} ${year}</strong><button data-step="1" aria-label="Next month">›</button><button data-today>Today</button></div></header>
      <div class="cal-filters" role="group" aria-label="Filter holiday type"><button data-type="" aria-pressed="${!type}">All</button><button data-type="PUBLIC_HOLIDAY" aria-pressed="${type==='PUBLIC_HOLIDAY'}">Public holiday</button><button data-type="CUTI_BERSAMA" aria-pressed="${type==='CUTI_BERSAMA'}">Cuti bersama</button></div>
      <div class="cal-layout"><div class="cal-main"><div class="cal-week" aria-hidden="true">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(x=>`<span>${x}</span>`).join('')}</div><div class="cal-grid" role="grid" aria-label="${MONTHS[month]} ${year}">${days.map(d=>{const key=dateKey(d), h=byDate.get(key);return `<button role="gridcell" class="cal-day ${d.getMonth()!==month?'outside':''} ${h?'has-holiday '+(h.type==='CUTI_BERSAMA'?'cuti':'public'):''} ${selected===key?'selected':''}" data-date="${key}" aria-label="${key}${h?': '+esc(h.name):''}" ${d.getMonth()!==month?'tabindex="-1"':''}><span>${d.getDate()}</span>${h?`<small>${esc(h.name)}</small>`:''}</button>`}).join('')}</div>
      <div class="cal-detail" aria-live="polite">${selected && byDate.has(selected)?`<strong>${esc(byDate.get(selected).name)}</strong><span>${selected} · ${esc(byDate.get(selected).type)}</span>`:'Select a date to see holiday details.'}</div>
      <div class="cal-state" aria-live="polite">${status==='loading'?'<p>Loading holidays… The first request can take a little longer while the API wakes up.</p>':status==='error'?`<p>${esc(error)}</p><button data-retry>Retry</button>`:rows.length===0?'<p>No holiday data is available for this year.</p>':''}</div></div>
      <aside class="cal-side"><h3>Coming up</h3>${upcoming.length?upcoming.map(h=>`<button class="cal-upcoming" data-date="${esc(h.date).slice(0,10)}"><time>${esc(h.date).slice(0,10)}</time><span>${esc(h.name)}<small>${esc(h.type)}</small></span></button>`).join(''):'<p>No upcoming holidays in this result.</p>'}<details><summary>API request &amp; response</summary><code>GET ${esc(apiBase())}/holidays?year=${year}${type?'&amp;type='+type:''}</code><pre>${esc(JSON.stringify(rows,null,2))}</pre></details></aside></div></section>`;
    root.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{cursor.setMonth(month+Number(b.dataset.step));selected='';load()});
    root.querySelector('[data-today]').onclick=()=>{cursor=new Date();selected=dateKey(cursor);load()};
    root.querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>{type=b.dataset.type;load()});
    root.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>{selected=b.dataset.date;render()});
    root.querySelector('[data-retry]')?.addEventListener('click',load);
    root.querySelector('.cal-grid').onkeydown=e=>{const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];if(delta){e.preventDefault();const d=localDate(e.target.dataset.date);d.setDate(d.getDate()+delta);selected=dateKey(d);if(d.getMonth()!==cursor.getMonth()){cursor=d;load()}else{render();root.querySelector(`[data-date="${selected}"]`)?.focus()}}};
  }
  async function load() { status='loading'; render(); const url=new URL('/holidays',apiBase());url.searchParams.set('year',cursor.getFullYear());if(type)url.searchParams.set('type',type);try{const res=await fetch(url);if(!res.ok)throw new Error(`Request failed (${res.status})`);const data=await res.json();rows=Array.isArray(data)?data:(data.holidays||data.data||[]);status='ready'}catch(e){status='error';error=e.message||'Could not load holidays.'}render() }
  document.addEventListener('apibasechange',load); load();
}
