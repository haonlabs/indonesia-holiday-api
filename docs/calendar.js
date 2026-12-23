const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export function monthGrid(year, month) {
  const first = new Date(year, month, 1), start = new Date(year, month, 1 - first.getDay());
  const weeks = Math.ceil(((new Date(year, month + 1, 0) - start) / 86400000 + 1) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
}
export function localDate(value) { const [y, m, d] = value.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }
export const SLOW_MS = 3000;
export const CAL_TIMEOUT_MS = 75000;
export function failureLabel(errorStatus) { return errorStatus ? `API error · HTTP ${errorStatus}` : 'API unreachable'; }
export function loadingLabel(elapsedMs) { return elapsedMs >= SLOW_MS ? 'Waking up… up to 1 min' : 'Loading holidays…'; }
export function progressWidth(elapsedMs) { return Math.min(95, Math.max(0, elapsedMs / 60000 * 100)); }
export function failureMessage(errorStatus, timedOut) {
  if (errorStatus) return `The server answered with HTTP ${errorStatus}`;
  return timedOut ? `The API didn’t answer within ${CAL_TIMEOUT_MS / 1000} s` : 'Could not reach the API';
}

const root = typeof document === 'undefined' ? null : document.querySelector('#calendar');
if (root) {
  const dateKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const MIN = new Date(2025, 0, 1), MAX = new Date(2027, 11, 31);
  const clampCursor = d => { if (d < MIN) return new Date(MIN); if (d > MAX) return new Date(MAX); return d; };
  const apiBase = () => (document.documentElement.dataset.apiBase || 'https://indonesia-holiday-api.onrender.com').replace(/\/+$/, '');
  const TYPE_LABEL = { PUBLIC_HOLIDAY: 'Libur nasional', CUTI_BERSAMA: 'Cuti bersama' };
  const ICONS = {
    left: 'M15 18 L9 12 L15 6', right: 'M9 18 L15 12 L9 6', down: 'M6 9 L12 15 L18 9',
    copy: 'M9 9 H20 V20 H9 Z M5 15 H4 V4 H15 V5', check: 'M5 12 L10 17 L19 7',
    calendar: 'M4 6 H20 V20 H4 Z M4 10 H20 M8 3 V7 M16 3 V7', alert: 'M12 3 L22 20 H2 Z M12 9 V14 M12 17 V17.5',
    refresh: 'M19.5 9 C18.2 6 15.3 4 12 4 C7.6 4 4 7.6 4 12 C4 16.4 7.6 20 12 20 C15.7 20 18.8 17.5 19.8 14 M20 4 V9 H15',
    arrow: 'M5 12 H19 M13 6 L19 12 L13 18',
  };
  const icon = (name, size = 20) => `<svg class="cal-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  // Cell labels use the short names from the FigCraft design; the full API name stays in the detail card and aria-label.
  const SHORT = [['Tahun Baru Islam', 'Tahun Baru Islam'], ['Imlek', 'Imlek'], ['Nyepi', 'Nyepi'], ['Idul Fitri', 'Idul Fitri'],
    ['Idul Adha', 'Idul Adha'], ['Jumat Agung', 'Jumat Agung'], ['Paskah', 'Paskah'], ['Hari Buruh', 'Hari Buruh'],
    ['Pancasila', 'Pancasila'], ['Kemerdekaan', 'Kemerdekaan'], ['Maulid', 'Maulid'], ['Waisak', 'Waisak'],
    ['Kenaikan', 'Kenaikan'], ['Natal', 'Natal'], ['Tahun Baru', 'Tahun Baru'], ["Isra Mi'raj", "Isra Mi'raj"]];
  const shortName = name => (SHORT.find(([k]) => String(name).includes(k)) || [])[1] || String(name);

  let cursor = clampCursor(new Date());
  let type = '', selected = dateKey(new Date()), rows = [], status = 'loading', error = '', errorStatus = 0;
  let requestId = 0, drawerOpen = false, drawerEnter = false, ms = 0, stamp = false, secTimer = null, loadStart = 0, lastUrlKey = '', urlFlip = null, slideToken = 0;

  function slideTo(dir, apply) {
    if (!dir || !document.startViewTransition) { apply(); return; }
    const token = ++slideToken;
    document.documentElement.dataset.calSlide = dir > 0 ? 'next' : 'prev';
    const cleanup = () => { if (token === slideToken) delete document.documentElement.dataset.calSlide; };
    let ran = false;
    const run = () => { if (!ran) { ran = true; apply(); } };
    try {
      const transition = document.startViewTransition(run);
      Promise.resolve(transition.ready).catch(() => {});
      Promise.resolve(transition.finished).then(cleanup, cleanup);
    } catch {
      cleanup();
      run();
    }
  }

  function jsonNode(value) {
    // API strings go in as textContent/text nodes, never innerHTML.
    const pre = document.createElement('pre');
    pre.className = 'cal-json';
    const text = JSON.stringify(value, null, 2);
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?)/g;
    let last = 0, m;
    const push = (s, cls) => { if (!s) return; if (cls) { const sp = document.createElement('span'); sp.className = cls; sp.textContent = s; pre.append(sp); } else pre.append(document.createTextNode(s)); };
    while ((m = re.exec(text))) {
      push(text.slice(last, m.index));
      push(m[1], m[2] ? 'tok-key' : 'tok-str');
      if (m[2]) push(m[2]);
      else if (m[3]) push(m[3], 'tok-num');
      last = re.lastIndex;
    }
    push(text.slice(last));
    return pre;
  }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  function breakText(date, offSet) {
    // A day off is a holiday from the API or a weekend; the band only shows for runs of 3+ days.
    const off = d => offSet.has(dateKey(d)) || d.getDay() === 0 || d.getDay() === 6;
    if (!off(date)) return '';
    let s = new Date(date), e = new Date(date);
    while (off(addDays(s, -1))) s = addDays(s, -1);
    while (off(addDays(e, 1))) e = addDays(e, 1);
    const len = Math.round((e - s) / 86400000) + 1;
    if (len < 3) return '';
    const mobile = window.innerWidth <= 760;
    const mon = d => d.toLocaleDateString('en-US', { month: 'short' });
    const monLong = d => d.toLocaleDateString('en-US', { month: 'long' });
    const wd = d => d.toLocaleDateString('en-US', { weekday: 'short' });
    const start = mobile ? `${s.getDate()}${s.getMonth() !== e.getMonth() ? ' ' + mon(s) : ''}` : `${wd(s)} ${s.getDate()}${s.getMonth() !== e.getMonth() ? ' ' + mon(s) : ''}`;
    const end = mobile ? `${e.getDate()} ${monLong(e)}` : `${wd(e)} ${e.getDate()} ${monLong(e)}`;
    const weekend = (s.getDay() === 5 && e.getDay() === 0) || (s.getDay() === 6 && e.getDay() === 1);
    return len === 3 && weekend ? `${len}-day weekend: ${start} to ${end}` : `Part of a ${len}-day break: ${start} to ${end}`;
  }

  function syncLoadingUI() {
    if (status !== 'loading') return;
    const elapsed = Math.max(0, performance.now() - loadStart);
    const pill = root.querySelector('[data-pill]');
    if (pill) {
      const label = loadingLabel(elapsed);
      if (pill.textContent !== label) pill.textContent = label;
    }
    const secsEl = root.querySelector('[data-secs]');
    if (secsEl) secsEl.textContent = `${Math.floor(elapsed / 1000)} s`;
    const progress = root.querySelector('[data-progress]');
    if (progress) progress.style.width = `${progressWidth(elapsed).toFixed(1)}%`;
  }

  function render() {
    const year = cursor.getFullYear(), month = cursor.getMonth();
    const now = performance.now();
    const urlKey = `${year}|${type}`;
    if (lastUrlKey && urlKey !== lastUrlKey) {
      const [prevYear, prevType] = lastUrlKey.split('|');
      const params = new Set();
      if (prevYear !== String(year)) params.add('year');
      if (prevType !== type) params.add('type');
      urlFlip = { params, start: now, until: now + 600 };
    } else if (urlFlip && now >= urlFlip.until) urlFlip = null;
    lastUrlKey = urlKey;
    const oldGrid = root.querySelector('[data-grid]');
    const oldRing = oldGrid?.querySelector('.cal-ring');
    let fromRing = null;
    if (oldGrid && oldRing) {
      const g = oldGrid.getBoundingClientRect(), r = oldRing.getBoundingClientRect();
      if (g.width && r.width) fromRing = { x: r.left - g.left, y: r.top - g.top };
    }
    const days = monthGrid(year, month);
    const filtered = rows.filter(x => !type || x.type === type);
    const byDate = new Map(rows.map(x => [String(x.date).slice(0, 10), x]));
    const shown = new Map(filtered.map(x => [String(x.date).slice(0, 10), x]));
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const upcoming = filtered.filter(x => localDate(x.date) >= todayStart).slice(0, 2);
    const inMonth = filtered.filter(x => { const d = localDate(x.date); return d.getFullYear() === year && d.getMonth() === month; });
    const nextAfterMonth = filtered.find(x => localDate(x.date) > new Date(year, month + 1, 0));
    const picked = selected ? localDate(selected) : null;
    const selHoliday = selected ? byDate.get(selected) : null;
    const nextHoliday = picked ? filtered.find(x => localDate(x.date) > picked) : null;
    const isLoading = status === 'loading';
    const url = `${apiBase()}/holidays?year=${year}${type ? `&type=${type}` : ''}`;
    const skeleton = isLoading && rows.length === 0;

    root.innerHTML = `<section class="holiday-calendar" aria-label="Holiday calendar">
      <div class="cal-toolbar">
        <div class="cal-nav">
          <button type="button" data-step="-1" aria-label="Previous month">${icon('left', 20)}</button>
          <strong data-month-title>${MONTHS[month]} ${year}</strong>
          <button type="button" data-step="1" aria-label="Next month">${icon('right', 20)}</button>
          <select data-year aria-label="Choose year">${[2025, 2026, 2027].map(y => `<option value="${y}" ${year === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
          <button type="button" data-today>Today</button>
        </div>
        <div class="cal-filters" role="group" aria-label="Filter holiday type">
          <button type="button" data-type="" aria-pressed="${!type}">All</button>
          <button type="button" data-type="PUBLIC_HOLIDAY" aria-pressed="${type === 'PUBLIC_HOLIDAY'}">Libur nasional</button>
          <button type="button" data-type="CUTI_BERSAMA" aria-pressed="${type === 'CUTI_BERSAMA'}">Cuti bersama</button>
        </div>
      </div>
      ${isLoading || status === 'error' ? `<div class="cal-statusrow"><span class="cal-pill ${status === 'error' ? 'is-error' : 'is-loading'}" role="status"><i></i><span data-pill></span></span>${isLoading ? '<span class="cal-progress" aria-hidden="true"><i data-progress></i></span><span class="cal-secs" data-secs></span>' : ''}</div>` : ''}
      ${status === 'error' ? `<div class="cal-message" role="alert">${icon('alert', 36)}<h3>Couldn’t load holidays</h3><p><span data-error></span> Try again, or check the server URL if you changed it.</p><div class="cal-msg-actions"><button type="button" class="cal-btn-dark" data-retry>${icon('refresh', 16)}<span>Retry</span></button><a class="cal-btn-light" href="#swagger">Change server</a></div></div>` : ''}
      ${!isLoading && status === 'ready' && rows.length === 0 ? `<div class="cal-message">${icon('calendar', 36)}<h3 data-empty-title></h3><p>The data hasn’t been published to this API. The calendar below still works.</p>${year !== 2026 ? '<button type="button" class="cal-btn-dark" data-year-back>Back to 2026</button>' : ''}</div>` : ''}
      <div class="cal-main">
        <div class="cal-grid-side">
          <div class="cal-week" aria-hidden="true">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x => `<span>${x}</span>`).join('')}</div>
          <div class="cal-grid" role="grid" aria-label="${MONTHS[month]} ${year}" ${isLoading ? 'aria-busy="true"' : ''} data-grid></div>
          <div class="cal-legend" aria-hidden="true">
            <span><i class="sw sw-public"></i>Libur nasional (public holiday)</span>
            <span><i class="sw sw-cuti"></i>Cuti bersama (collective leave)</span>
            <span class="legend-today"><i class="sw sw-today"></i>Today / selected</span>
          </div>
          ${status === 'ready' && rows.length > 0 && inMonth.length === 0 ? `<div class="cal-hint"><span data-hint></span>${nextAfterMonth ? `<button type="button" class="cal-nextlink" data-next-month><span data-next-label></span>${icon('arrow', 16)}</button>` : ''}</div>` : ''}
        </div>
        <aside class="cal-detail" aria-live="polite" data-detail></aside>
      </div>
      <div class="cal-upnext">
        <h3>Up next</h3>
        <div class="cal-upnext-row" data-upnext></div>
      </div>
      <div class="cal-request">
        <span class="cal-method">GET</span>
        <span class="cal-url" data-url></span>
        <span class="cal-meta" data-meta></span>
        <button type="button" class="cal-barbtn" data-copy-url>${icon('copy', 16)}<span data-copy-label>Copy URL</span></button>
        <button type="button" class="cal-barbtn" data-response aria-expanded="${drawerOpen}"><span>Response</span>${icon('down', 16)}</button>
      </div>
      ${drawerOpen ? `<div class="cal-drawer"><div class="cal-drawer-head"><span data-drawer-status></span><button type="button" class="cal-copyjson" data-copy-json>${icon('copy', 15)}<span data-copyjson-label>Copy</span></button></div><div data-drawer-body></div></div>` : ''}
    </section>`;

    const pill = root.querySelector('[data-pill]');
    if (pill && status === 'error') pill.textContent = failureLabel(errorStatus);
    syncLoadingUI();
    const errEl = root.querySelector('[data-error]');
    if (errEl) errEl.textContent = error ? `${error}.` : 'The server didn’t answer.';
    const emptyTitle = root.querySelector('[data-empty-title]');
    if (emptyTitle) emptyTitle.textContent = `No holidays for ${year} yet`;

    const grid = root.querySelector('[data-grid]');
    if (skeleton) {
      grid.classList.add('is-skeleton');
      for (let i = 0; i < 35; i++) grid.append(el('span', 'cal-skel'));
      const note = el('p', 'cal-skel-note', 'The free server sleeps when idle. Waking it up can take up to about a minute.');
      grid.after(note);
    } else {
      const todayKey = dateKey(new Date());
      days.forEach((d, i) => {
        const key = dateKey(d), outside = d.getMonth() !== month;
        const h = outside ? undefined : shown.get(key);
        const b = el('button', `cal-day${outside ? ' outside' : ''}${d.getDay() === 0 ? ' sun' : ''}${h ? ' has-holiday ' + (h.type === 'CUTI_BERSAMA' ? 'cuti' : 'public') : ''}${selected === key ? ' selected' : ''}`);
        b.type = 'button'; b.dataset.date = key;
        b.setAttribute('role', 'gridcell');
        b.setAttribute('aria-label', h ? `${key}: ${h.name}` : key);
        if (outside) b.tabIndex = -1;
        if (stamp && h) { b.classList.add('stamp'); b.style.animationDelay = `${Math.min(i * 12, 300)}ms`; }
        const numRow = el('span', 'cal-numrow');
        numRow.append(el('span', 'cal-num', String(d.getDate())));
        if (key === todayKey) numRow.append(el('span', 'cal-today-dot'));
        b.append(numRow);
        if (h) b.append(el('small', undefined, shortName(h.name)));
        grid.append(b);
      });
      const selCell = grid.querySelector('.cal-day.selected');
      if (selCell) {
        const ring = el('span', 'cal-ring');
        ring.setAttribute('aria-hidden', 'true');
        const x = selCell.offsetLeft, y = selCell.offsetTop;
        ring.style.width = `${selCell.offsetWidth}px`;
        ring.style.height = `${selCell.offsetHeight}px`;
        ring.style.transform = `translate(${x}px, ${y}px)`;
        grid.append(ring);
        if (fromRing && ring.animate && (Math.abs(fromRing.x - x) > .5 || Math.abs(fromRing.y - y) > .5)) {
          ring.animate([
            { transform: `translate(${fromRing.x}px, ${fromRing.y}px)` },
            { transform: `translate(${x}px, ${y}px)` }
          ], { duration: 240, easing: 'cubic-bezier(.16, 1, .3, 1)' });
        }
      }
    }

    const hint = root.querySelector('[data-hint]');
    if (hint) hint.textContent = type ? `No ${TYPE_LABEL[type].toLowerCase()} in ${MONTHS[month]}.` : `No holidays in ${MONTHS[month]}.`;
    const nextLabel = root.querySelector('[data-next-label]');
    if (nextLabel && nextAfterMonth) { const d = localDate(nextAfterMonth.date); nextLabel.textContent = `Next: ${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'long' })}`; }

    // Detail card
    const detail = root.querySelector('[data-detail]');
    if (!selected) {
      detail.append(el('p', 'cal-detail-empty', 'Select a date to see details.'));
    } else {
      const top = el('div', 'cal-detail-top');
      const numCls = 'cal-detail-num' + (selHoliday ? (selHoliday.type === 'CUTI_BERSAMA' ? ' is-cuti' : ' is-public') : '');
      top.append(el('span', numCls, String(picked.getDate())));
      const when = el('div', 'cal-when');
      when.append(el('span', 'cal-detail-date', picked.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })));
      if (selHoliday) {
        const chip = el('span', `cal-chip ${selHoliday.type === 'CUTI_BERSAMA' ? 'chip-cuti' : 'chip-public'}`, TYPE_LABEL[selHoliday.type] || selHoliday.type);
        when.append(chip);
      } else {
        when.append(el('span', 'cal-working', 'Working day'));
      }
      top.append(when);
      detail.append(top);
      if (selHoliday) {
        detail.append(el('h3', 'cal-detail-name', String(selHoliday.name)));
        const band = breakText(picked, new Set(rows.map(x => String(x.date).slice(0, 10))));
        if (band) {
          const bandEl = el('div', 'cal-band');
          bandEl.innerHTML = icon('calendar', 18);
          bandEl.append(el('span', undefined, band));
          detail.append(bandEl);
        }
        const rec = {};
        if (selHoliday.id) rec.id = String(selHoliday.id).length > 20 ? `${String(selHoliday.id).slice(0, 18)}…` : selHoliday.id;
        rec.date = String(selHoliday.date).slice(0, 10);
        rec.type = selHoliday.type;
        if (selHoliday.year !== undefined) rec.year = selHoliday.year;
        // Mobile detail omits the record block per the FigCraft mobile frame; full JSON stays in the Response drawer.
        if (window.innerWidth > 760) {
          const box = el('div', 'cal-record');
          box.append(jsonNode(rec));
          detail.append(box);
        }
      } else if (nextHoliday) {
        const d = localDate(nextHoliday.date);
        const btn = el('button', 'cal-nextday');
        btn.type = 'button'; btn.dataset.date = String(nextHoliday.date).slice(0, 10);
        btn.append(el('span', undefined, `Next: ${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'long' })}, ${shortName(nextHoliday.name)}`));
        btn.insertAdjacentHTML('beforeend', icon('arrow', 16));
        detail.append(btn);
      }
    }

    // Up next
    const upnext = root.querySelector('[data-upnext]');
    if (isLoading && rows.length === 0) {
      upnext.append(el('p', 'cal-upnext-empty', 'Loading…'));
    } else {
      upcoming.forEach(h => {
        const d = localDate(h.date);
        const card = el('button', 'cal-upcard');
        card.type = 'button'; card.dataset.date = String(h.date).slice(0, 10);
        const when = el('span', 'cal-upcard-when');
        when.append(el('span', `cal-upcard-day ${h.type === 'CUTI_BERSAMA' ? 'is-cuti' : 'is-public'}`, String(d.getDate())));
        when.append(el('span', 'cal-upcard-mon', d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()));
        card.append(when);
        const body = el('span', 'cal-upcard-body');
        body.append(el('span', 'cal-upcard-name', String(h.name)));
        const meta = el('span', 'cal-upcard-meta');
        meta.append(el('span', `cal-chip chip-sm ${h.type === 'CUTI_BERSAMA' ? 'chip-cuti' : 'chip-public'}`, TYPE_LABEL[h.type] || h.type));
        const diff = Math.round((d - todayStart) / 86400000);
        meta.append(el('span', 'cal-upcard-rel', diff === 0 ? 'today' : diff === 1 ? 'in 1 day' : `in ${diff} days`));
        body.append(meta);
        card.append(body);
        upnext.append(card);
      });
      const lastShown = upcoming[upcoming.length - 1];
      const yearEnded = !lastShown || !filtered.some(x => localDate(x.date) > localDate(lastShown.date));
      if (yearEnded) {
        const noteCard = el('div', 'cal-upnext-note');
        noteCard.innerHTML = icon('calendar', 22);
        noteCard.append(el('span', undefined, type ? `No more ${TYPE_LABEL[type].toLowerCase()} holidays in ${year}. The list ends at 31 Dec ${year}.` : `${year + 1} data isn’t published yet. The list ends at 31 Dec ${year}.`));
        upnext.append(noteCard);
      }
    }

    const urlEl = root.querySelector('[data-url]');
    urlEl.textContent = '';
    const q = url.indexOf('?');
    if (q === -1) urlEl.textContent = url;
    else {
      urlEl.append(document.createTextNode(url.slice(0, q + 1)));
      url.slice(q + 1).split('&').forEach((pair, index) => {
        if (index) urlEl.append(document.createTextNode('&'));
        const key = pair.split('=')[0];
        if (urlFlip && urlFlip.params.has(key)) {
          const span = el('span', 'cal-param is-hl', pair);
          span.style.animationDelay = `${-Math.min(600, Math.max(0, now - urlFlip.start))}ms`;
          urlEl.append(span);
        } else urlEl.append(document.createTextNode(pair));
      });
    }
    root.querySelector('[data-meta]').textContent = isLoading ? 'pending…' : status === 'error' ? `failed${errorStatus ? ` · ${errorStatus}` : ''}` : `200 · ${rows.length} records · ${ms} ms`;

    if (drawerOpen) {
      root.querySelector('[data-drawer-status]').textContent = status === 'error' ? 'Error application/json' : '200 application/json';
      const body = root.querySelector('[data-drawer-body]');
      if (isLoading) body.append(el('pre', 'cal-json', 'pending…'));
      else if (status === 'error') body.append(el('pre', 'cal-json', error || 'Could not load holidays.'));
      else body.append(jsonNode(rows));
      if (drawerEnter) {
        drawerEnter = false;
        const drawer = root.querySelector('.cal-drawer');
        if (drawer && drawer.animate) {
          const margin = parseFloat(getComputedStyle(drawer).marginTop) || 0;
          const height = drawer.offsetHeight;
          drawer.style.overflow = 'hidden';
          const anim = drawer.animate([
            { height: '0px', marginTop: '0px', opacity: 0 },
            { height: `${height}px`, marginTop: `${margin}px`, opacity: 1 }
          ], { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)' });
          const clear = () => { drawer.style.overflow = ''; };
          anim.onfinish = clear; anim.oncancel = clear;
        }
      }
    }

    root.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
      const step = Number(b.dataset.step);
      slideTo(step, () => {
        cursor = clampCursor(new Date(cursor.getFullYear(), cursor.getMonth() + step, cursor.getDate()));
        selected = ''; load();
      });
    });
    root.querySelector('[data-today]').onclick = () => {
      const target = clampCursor(new Date());
      const dir = target.getFullYear() !== cursor.getFullYear() || target.getMonth() !== cursor.getMonth() ? (target > cursor ? 1 : -1) : 0;
      slideTo(dir, () => { cursor = target; selected = dateKey(cursor); load(); });
    };
    root.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { type = b.dataset.type; stamp = true; load(); });
    root.querySelector('[data-year]').onchange = e => {
      const targetYear = Math.min(2027, Math.max(2025, Number(e.target.value)));
      const dir = targetYear > cursor.getFullYear() ? 1 : targetYear < cursor.getFullYear() ? -1 : 0;
      slideTo(dir, () => { cursor = clampCursor(new Date(targetYear, cursor.getMonth(), cursor.getDate())); selected = ''; load(); });
    };
    root.querySelector('[data-year-back]')?.addEventListener('click', () => {
      const dir = 2026 > cursor.getFullYear() ? 1 : 2026 < cursor.getFullYear() ? -1 : 0;
      slideTo(dir, () => { cursor = new Date(2026, cursor.getMonth(), cursor.getDate()); load(); });
    });
    root.querySelector('[data-next-month]')?.addEventListener('click', () => {
      if (!nextAfterMonth) return;
      const d = localDate(nextAfterMonth.date);
      const dir = d.getFullYear() > cursor.getFullYear() || (d.getFullYear() === cursor.getFullYear() && d.getMonth() > cursor.getMonth()) ? 1 : -1;
      slideTo(dir, () => { cursor = clampCursor(new Date(d.getFullYear(), d.getMonth(), 1)); load(); });
    });
    root.querySelector('[data-retry]')?.addEventListener('click', load);
    root.querySelector('[data-response]').onclick = () => {
      const btn = root.querySelector('[data-response]');
      if (!drawerOpen) { drawerOpen = true; drawerEnter = true; render(); return; }
      drawerOpen = false;
      btn.setAttribute('aria-expanded', 'false');
      const drawer = root.querySelector('.cal-drawer');
      if (drawer && drawer.animate) {
        const margin = parseFloat(getComputedStyle(drawer).marginTop) || 0;
        const height = drawer.offsetHeight;
        drawer.style.overflow = 'hidden';
        const anim = drawer.animate([
          { height: `${height}px`, marginTop: `${margin}px`, opacity: 1 },
          { height: '0px', marginTop: '0px', opacity: 0 }
        ], { duration: 180, easing: 'cubic-bezier(.16, 1, .3, 1)' });
        const done = () => { if (drawer.isConnected) render(); };
        anim.onfinish = done; anim.oncancel = done;
      } else render();
    };
    const copyFeedback = (btn, labelEl, doneText, restoreText) => {
      labelEl.textContent = doneText;
      const svg = btn.querySelector('svg');
      const size = svg ? Number(svg.getAttribute('width')) || 16 : 16;
      if (svg) svg.outerHTML = icon('check', size);
      btn.classList.add('is-copied');
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => {
        if (!labelEl.isConnected) return;
        labelEl.textContent = restoreText;
        const current = btn.querySelector('svg');
        if (current) current.outerHTML = icon('copy', Number(current.getAttribute('width')) || size);
        btn.classList.remove('is-copied');
      }, 1500);
    };
    root.querySelector('[data-copy-url]').onclick = async e => {
      try { await navigator.clipboard.writeText(url); } catch { /* clipboard can be unavailable on http; label still confirms the attempt */ }
      copyFeedback(e.currentTarget, root.querySelector('[data-copy-label]'), 'Copied', 'Copy URL');
    };
    root.querySelector('[data-copy-json]')?.addEventListener('click', async e => {
      try { await navigator.clipboard.writeText(JSON.stringify(rows, null, 2)); } catch { /* see above */ }
      copyFeedback(e.currentTarget, root.querySelector('[data-copyjson-label]'), 'Copied', 'Copy');
    });
    root.querySelectorAll('[data-date]').forEach(b => b.onclick = () => {
      selected = b.dataset.date;
      const d = localDate(selected);
      if (d.getFullYear() !== year || d.getMonth() !== month) {
        slideTo(d > cursor ? 1 : -1, () => { cursor = clampCursor(new Date(d.getFullYear(), d.getMonth(), d.getDate())); load(); });
      } else render();
    });
    grid.onkeydown = e => {
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (!delta || !e.target.dataset?.date) return;
      e.preventDefault();
      const d = addDays(localDate(e.target.dataset.date), delta);
      selected = dateKey(d);
      if (d.getFullYear() !== year || d.getMonth() !== month) {
        slideTo(delta > 0 ? 1 : -1, () => { cursor = clampCursor(d); load(); });
      } else { render(); root.querySelector(`[data-date="${selected}"]`)?.focus(); }
    };
    let touchStart = null;
    grid.addEventListener('touchstart', e => {
      const t = e.touches[0];
      if (t) touchStart = { x: t.clientX, y: t.clientY };
    }, { passive: true });
    grid.addEventListener('touchend', e => {
      const start = touchStart, t = e.changedTouches[0];
      touchStart = null;
      if (!start || !t) return;
      const dx = t.clientX - start.x, dy = t.clientY - start.y;
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
      const step = dx < 0 ? 1 : -1;
      slideTo(step, () => {
        cursor = clampCursor(new Date(cursor.getFullYear(), cursor.getMonth() + step, cursor.getDate()));
        selected = ''; load();
      });
    }, { passive: true });
    stamp = false;
  }

  async function load() {
    const current = ++requestId;
    status = 'loading'; error = ''; errorStatus = 0; loadStart = performance.now();
    clearInterval(secTimer);
    secTimer = setInterval(syncLoadingUI, 500);
    render();
    const loadYear = clampCursor(cursor).getFullYear();
    const reqUrl = new URL('/holidays', apiBase());
    reqUrl.searchParams.set('year', loadYear);
    if (type) reqUrl.searchParams.set('type', type);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CAL_TIMEOUT_MS);
    try {
      const res = await fetch(reqUrl, { signal: controller.signal });
      if (current !== requestId) return;
      if (!res.ok) {
        errorStatus = res.status;
        error = failureMessage(res.status, false);
        rows = []; status = 'error';
      } else {
        const data = await res.json();
        if (current !== requestId) return;
        ms = Math.max(1, Math.round(performance.now() - loadStart));
        rows = Array.isArray(data) ? data : (data.holidays || data.data || []);
        status = 'ready';
        stamp = true;
      }
    } catch (err) {
      if (current !== requestId) return;
      rows = []; status = 'error'; errorStatus = 0;
      if (err?.name === 'AbortError') error = failureMessage(0, true);
      else if (err instanceof SyntaxError) error = 'The server returned an unreadable response';
      else error = failureMessage(0, false);
    } finally {
      clearTimeout(timeout);
    }
    clearInterval(secTimer);
    render();
  }
  document.addEventListener('apibasechange', load);
  load();
}
