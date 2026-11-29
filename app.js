import { db } from './db.js';
import config from './config.js';
import { vehicleStatus, latestReading, today, daysBetween } from './logic.js';
import { defaultItems, decodeVin } from './templates.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (x) => (x == null || x === '' ? '' : Number(x).toLocaleString('en-US'));
const num = (s) => {
  const v = String(s ?? '').replace(/[^\d.]/g, '');
  return v === '' ? null : Number(v);
};
const int = (s) => {
  const v = num(s);
  return v == null ? null : Math.round(v);
};
const money = (x) => (x == null ? '' : '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate(s, forceYear) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  const sameYear = y === new Date().getFullYear();
  return `${MON[m - 1]} ${d}${sameYear && !forceYear ? '' : `, ${y}`}`;
}
function monthYear(s) {
  const [y, m] = s.split('-').map(Number);
  return `${MON[m - 1]} ${y}`;
}
function inTime(d) {
  if (d <= 0) return 'Today';
  if (d < 45) return `${d} day${d === 1 ? '' : 's'}`;
  if (d < 730) return `${Math.round(d / 30.44)} mo`;
  return `${(d / 365.25).toFixed(1).replace(/\.0$/, '')} yr`;
}
function ago(s) {
  const d = daysBetween(s, today());
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 60) return `${d} days ago`;
  return shortDate(s, true);
}

const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  cam: '<svg viewBox="0 0 24 24" style="width:16px;height:16px;vertical-align:-3px"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24" style="width:18px;height:18px"><path d="m9 6 6 6-6 6"/></svg>',
};

const S = {
  user: null,
  data: { vehicles: [], items: [], odometer: [], services: [] },
  vid: null,
  tab: 'due',
};
try {
  S.vid = localStorage.getItem('vid');
  S.tab = localStorage.getItem('tab') || 'due';
} catch {}

const active = () => S.data.vehicles.filter((v) => !v.archived).sort((a, b) => a.created_at.localeCompare(b.created_at));
const vehicle = () => S.data.vehicles.find((v) => v.id === S.vid) || active()[0] || null;
const itemsOf = (vid) => S.data.items.filter((i) => i.vehicle_id === vid).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
const currentOf = (vid) => latestReading(S.data.odometer.filter((r) => r.vehicle_id === vid));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 2200);
}
async function guard(fn, btn) {
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    toast(e.message || 'Something went wrong');
  } finally {
    if (btn) btn.disabled = false;
  }
}
function setVid(id) {
  S.vid = id;
  try {
    localStorage.setItem('vid', id);
  } catch {}
}

/* ---------- Render ---------- */

function render() {
  const app = $('#app');
  if (!S.user) {
    $('#tabs').hidden = true;
    return renderAuth(app);
  }
  $('#tabs').hidden = false;
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (S.tab === 'history') app.innerHTML = historyView();
  else if (S.tab === 'garage') app.innerHTML = garageView();
  else app.innerHTML = dueView();
  bindView(app);
  if (S.tab === 'garage') refreshPushState();
}

function pills() {
  const vs = active();
  if (vs.length < 2) return vs.length ? `<h1>${esc(vs[0].name)}</h1>` : '';
  const cur = vehicle();
  return `<div class="pills">${vs.map((v) => `<button class="pill ${v.id === cur?.id ? 'on' : ''}" data-vid="${v.id}">${esc(v.name)}</button>`).join('')}</div>`;
}

function dueView() {
  const v = vehicle();
  if (!v) return `<div class="empty"><p>Add your first vehicle to start tracking service.</p><button class="btn" data-act="add-vehicle">${ICON.plus}Add vehicle</button></div>`;
  const st = vehicleStatus(v, S.data);
  const c = st.current;
  const age = c ? daysBetween(c.date, today()) : null;
  const stale = age != null && age >= 21;
  const odo = `
    <button class="card odo ${stale ? 'stale' : ''}" data-act="odo">
      <div class="grow">
        <div class="big num">${c ? n(c.miles) : '—'}<small>mi</small></div>
        <div class="sub small muted">${c ? `Updated ${ago(c.date)}` : 'No reading'} · ${st.estimated ? '' : '~'}${n(st.rate)} mi/mo${st.estimated ? '' : ' assumed'}</div>
      </div>
      <span class="go">${ICON.edit}</span>
    </button>`;
  const rows = st.items.map((r) => dueRow(r)).join('');
  return `${pills()}${odo}
    <h2>Service</h2>
    <div class="card list">${rows}<button class="row plain link" data-act="add-item">${ICON.plus}<span class="grow">Add service item</span></button></div>
    <button class="fab" data-act="log">${ICON.plus}Log service</button>`;
}

function dueRow(r) {
  const { item, state } = r;
  let main = '';
  let sub = '';
  if (state === 'off') {
    main = '—';
  } else if (state === 'overdue') {
    main = 'Overdue';
    sub = r.milesLeft != null && r.milesLeft <= 0 ? `${n(-r.milesLeft)} mi over` : `since ${shortDate(r.dueDate)}`;
  } else {
    const byMiles = r.milesLeft != null && (!r.dueDate || r.predictedDate !== r.dueDate);
    main = byMiles ? `${n(r.milesLeft)} mi` : inTime(r.daysLeft);
    sub = byMiles ? (r.daysLeft > 365 ? `~${monthYear(r.predictedDate)}` : `~${shortDate(r.predictedDate)}`) : '';
  }
  const target = [r.dueMiles != null ? `${n(r.dueMiles)} mi` : '', r.dueDate ? shortDate(r.dueDate, true) : ''].filter(Boolean).join(' or ');
  return `<button class="row ${state}" data-item="${item.id}">
    <span class="bar"></span>
    <span class="grow"><div class="t">${esc(item.name)}</div><div class="s num">${target ? `At ${target}` : 'No interval set'}</div></span>
    <span class="r num"><b>${main}</b>${sub}</span>
  </button>`;
}

function historyView() {
  const v = vehicle();
  if (!v) return `<h1>History</h1><div class="empty">No vehicles yet.</div>`;
  const list = S.data.services.filter((s) => s.vehicle_id === v.id).sort((a, b) => b.date.localeCompare(a.date) || (b.miles || 0) - (a.miles || 0));
  const total = list.reduce((t, s) => t + (Number(s.cost) || 0), 0);
  const names = (s) => s.item_ids.map((id) => S.data.items.find((i) => i.id === id)?.name).filter(Boolean).join(', ') || 'Service';
  const rows = list
    .map(
      (s) => `<button class="row plain" data-service="${s.id}">
      <span class="grow"><div class="t">${esc(names(s))}</div><div class="s num">${shortDate(s.date, true)}${s.miles != null ? ` · ${n(s.miles)} mi` : ''}${s.shop ? ` · ${esc(s.shop)}` : ''}</div></span>
      <span class="r num"><b>${money(s.cost)}</b>${s.photo_path ? ICON.cam : ''}</span>
    </button>`,
    )
    .join('');
  return `${active().length > 1 ? pills() : `<h1>${esc(v.name)}</h1>`}
    <h2>${list.length} service${list.length === 1 ? '' : 's'}${total ? ` · ${money(total)}` : ''}</h2>
    <div class="card list">${rows || `<div class="row plain muted">Nothing logged yet.</div>`}</div>
    <button class="fab" data-act="log">${ICON.plus}Log service</button>`;
}

function vehicleRow(v) {
  const c = currentOf(v.id);
  const desc = [v.year, v.make, v.model, v.engine].filter(Boolean).join(' ');
  return `<button class="row plain" data-vehicle="${v.id}">
    <span class="grow"><div class="t">${esc(v.name)}</div><div class="s">${esc(desc)}</div></span>
    <span class="r num">${c ? `${n(c.miles)} mi` : ''}</span>${ICON.chev}
  </button>`;
}

function garageView() {
  const arch = S.data.vehicles.filter((v) => v.archived);
  return `<h1>Garage</h1>
    <div class="card list">${active().map(vehicleRow).join('') || `<div class="row plain muted">No vehicles.</div>`}
      <button class="row plain link" data-act="add-vehicle">${ICON.plus}<span class="grow">Add vehicle</span></button>
    </div>
    ${arch.length ? `<h2>Archived</h2><div class="card list">${arch.map(vehicleRow).join('')}</div>` : ''}
    <h2>Reminders</h2>
    <div class="card"><div class="setting"><div><div class="t" id="push-label">Push notifications</div><div class="small muted" id="push-sub">Checking…</div></div><button class="btn ghost" id="push-btn" hidden></button></div></div>
    <h2>Account</h2>
    <div class="card"><div class="setting"><div class="small muted">${esc(db.demo ? 'Demo mode (data stays on this device)' : displayName(S.user.email))}</div><button class="btn ghost" data-act="signout">Sign out</button></div></div>`;
}

function bindView(app) {
  app.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.vid) {
      setVid(b.dataset.vid);
      render();
    } else if (b.dataset.item) itemSheet(b.dataset.item);
    else if (b.dataset.service) serviceSheet({ id: b.dataset.service });
    else if (b.dataset.vehicle) vehicleSheet(b.dataset.vehicle);
    else if (b.dataset.act === 'odo') odoSheet();
    else if (b.dataset.act === 'log') serviceSheet({});
    else if (b.dataset.act === 'add-vehicle') addVehicleSheet();
    else if (b.dataset.act === 'add-item') itemEditSheet(vehicle().id);
    else if (b.dataset.act === 'signout') guard(() => db.signOut());
  };
}

/* ---------- Sign in ---------- */

// Usernames are stored as placeholder emails on a reserved domain (no mail is ever sent).
const USER_DOMAIN = 'car-care.invalid';
const toLogin = (name) => {
  const v = name.trim().toLowerCase();
  if (v.includes('@')) return v; // existing email accounts keep working
  if (!/^[a-z0-9._-]{3,30}$/.test(v)) throw new Error('Username: 3–30 letters, numbers, . _ or -');
  return `${v}@${USER_DOMAIN}`;
};
export const displayName = (email = '') => (email.endsWith('@' + USER_DOMAIN) ? email.split('@')[0] : email);

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function loadGoogle() {
  return (loadGoogle.p ||= new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.async = true;
    sc.onload = res;
    sc.onerror = () => rej(new Error('Google sign-in unavailable'));
    document.head.appendChild(sc);
  }));
}
async function mountGoogle(el, onError) {
  if (!config.GOOGLE_CLIENT_ID || db.demo) return el.remove();
  try {
    await loadGoogle();
    const raw = crypto.randomUUID() + crypto.randomUUID();
    google.accounts.id.initialize({
      client_id: config.GOOGLE_CLIENT_ID,
      nonce: await sha256Hex(raw),
      use_fedcm_for_button: true,
      callback: (resp) => db.signInWithGoogle(resp.credential, raw).catch((e) => onError(e.message)),
    });
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    google.accounts.id.renderButton(el, { theme: dark ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(400, el.clientWidth || 320) });
  } catch (e) {
    el.remove();
  }
}

function renderAuth(app) {
  let mode = 'in';
  const draw = () => {
    app.innerHTML = `<div class="auth">
      <img class="logo" src="icons/icon-192.png" alt="">
      <h1>Car Care</h1>
      <div id="gbtn" class="gbtn"></div>
      <div class="or" id="or"><span>or</span></div>
      <form autocomplete="on">
        <label class="f"><span>Username or email</span><input name="user" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label class="f"><span>Password</span><input name="password" type="password" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" minlength="6" required></label>
        <div class="err" id="err"></div>
        <button class="btn wide" style="margin-top:8px">${mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <p class="small muted" style="text-align:center;margin-top:18px">${mode === 'in' ? 'New here?' : 'Have an account?'} <button type="button" class="link" id="swap">${mode === 'in' ? 'Create account' : 'Sign in'}</button></p>
    </div>`;
    const err = (m) => ($('#err', app).textContent = m);
    mountGoogle($('#gbtn', app), err).then(() => {
      if (!$('#gbtn', app)) $('#or', app)?.remove();
    });
    $('#swap', app).onclick = () => {
      mode = mode === 'in' ? 'up' : 'in';
      draw();
    };
    $('form', app).onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = $('button.btn', app);
      btn.disabled = true;
      err('');
      try {
        const login = toLogin(f.get('user'));
        if (mode === 'in') await db.signIn(login, f.get('password'));
        else {
          const r = await db.signUp(login, f.get('password'));
          if (r.needsConfirm) err('Account created. Check your email to confirm, then sign in.');
        }
      } catch (ex) {
        err(/invalid login/i.test(ex.message) ? 'Wrong username or password' : /already registered/i.test(ex.message) ? 'That username is taken' : ex.message);
      } finally {
        btn.disabled = false;
      }
    };
  };
  draw();
}

/* ---------- Sheets ---------- */

const dlg = $('#sheet');
let sheetOpen = false;
function openSheet(title, body, bind) {
  $('.sheet-inner', dlg).innerHTML = `<div class="sheet-head"><h3>${title}</h3><button class="x" data-close aria-label="Close">${ICON.x}</button></div>${body}`;
  $('[data-close]', dlg).onclick = closeSheet;
  if (!dlg.open) {
    dlg.showModal();
    if (!sheetOpen) history.pushState({ sheet: 1 }, '');
    sheetOpen = true;
  }
  bind?.($('.sheet-inner', dlg));
}
function closeSheet() {
  if (!dlg.open) return;
  dlg.close();
}
dlg.addEventListener('close', () => {
  if (sheetOpen) {
    sheetOpen = false;
    if (history.state?.sheet) history.back();
  }
});
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) closeSheet();
});
window.addEventListener('popstate', () => {
  if (sheetOpen) {
    sheetOpen = false;
    dlg.close();
  }
});

async function reload() {
  S.data = await db.loadAll();
  render();
}

/* Odometer */
function odoSheet() {
  const v = vehicle();
  if (!v) return;
  const c = currentOf(v.id);
  const recent = S.data.odometer.filter((r) => r.vehicle_id === v.id).sort((a, b) => b.date.localeCompare(a.date) || b.miles - a.miles).slice(0, 5);
  openSheet(
    `${esc(v.name)} odometer`,
    `<form>
      <input class="huge num" name="miles" inputmode="numeric" autocomplete="off" value="${c ? c.miles : ''}" aria-label="Miles">
      <label class="f"><span>Date</span><input name="date" type="date" value="${today()}" max="${today()}"></label>
      <button class="btn wide" style="margin-top:16px">Save</button>
    </form>
    ${recent.length ? `<h2>Recent</h2><div class="card list">${recent.map((r) => `<div class="row plain"><span class="grow num">${n(r.miles)} mi</span><span class="r">${shortDate(r.date, true)}</span><button class="x" data-del="${r.id}" aria-label="Delete reading">${ICON.x}</button></div>`).join('')}</div>` : ''}`,
    (el) => {
      const inp = $('[name=miles]', el);
      setTimeout(() => {
        inp.focus();
        inp.select();
      }, 50);
      $('form', el).onsubmit = (e) => {
        e.preventDefault();
        const miles = int(inp.value);
        const date = $('[name=date]', el).value || today();
        if (miles == null) return toast('Enter miles');
        if (c && miles < c.miles && !confirm(`That's less than the last reading (${n(c.miles)} mi). Save anyway?`)) return;
        guard(async () => {
          await db.insert('odometer', { vehicle_id: v.id, miles, date });
          closeSheet();
          await reload();
          toast('Mileage saved');
        }, $('button.btn', el));
      };
      $$('[data-del]', el).forEach(
        (b) =>
          (b.onclick = () => {
            if (!confirm('Delete this reading?')) return;
            guard(async () => {
              await db.remove('odometer', b.dataset.del);
              await reload();
              odoSheet();
            });
          }),
      );
    },
  );
}

/* Item detail */
function itemSheet(id) {
  const v = vehicle();
  const st = vehicleStatus(v, S.data).items.find((r) => r.item.id === id);
  if (!st) return;
  const { item } = st;
  const every = [item.interval_miles ? `${n(item.interval_miles)} mi` : '', item.interval_months ? `${item.interval_months} mo` : ''].filter(Boolean).join(' / ') || '—';
  const first = !st.last && (item.first_miles || item.first_months) ? [item.first_miles ? `${n(item.first_miles)} mi` : '', item.first_months ? `${item.first_months} mo` : ''].filter(Boolean).join(' / ') : '';
  const target = [st.dueMiles != null ? `${n(st.dueMiles)} mi` : '', st.dueDate ? shortDate(st.dueDate, true) : ''].filter(Boolean).join(' or ');
  const label = { overdue: 'Overdue', soon: 'Due soon', ok: 'OK', off: '—' }[st.state];
  openSheet(
    esc(item.name),
    `<div class="${st.state}"><span class="tag">${label}</span></div>
    <dl class="kv num">
      <dt>Due at</dt><dd>${target || '—'}</dd>
      ${st.predictedDate && st.state !== 'off' ? `<dt>Expected</dt><dd>~${shortDate(st.predictedDate, true)}</dd>` : ''}
      <dt>Every</dt><dd>${every}</dd>
      ${first ? `<dt>First</dt><dd>${first}</dd>` : ''}
      <dt>Last done</dt><dd>${st.last ? `${shortDate(st.last.date, true)}${st.last.miles != null ? ` · ${n(st.last.miles)} mi` : ''}` : 'Not logged'}</dd>
    </dl>
    <div class="btns"><button class="btn ghost" data-edit>${ICON.edit}Edit</button><button class="btn" data-log>Log service</button></div>`,
    (el) => {
      $('[data-edit]', el).onclick = () => itemEditSheet(v.id, item.id);
      $('[data-log]', el).onclick = () => serviceSheet({ preselect: [item.id] });
    },
  );
}

/* Item edit / add */
function itemEditSheet(vid, id) {
  const item = id ? S.data.items.find((i) => i.id === id) : null;
  const c = currentOf(vid);
  const val = (k) => item?.[k] ?? '';
  openSheet(
    item ? 'Edit item' : 'New item',
    `<form>
      <label class="f"><span>Name</span><input name="name" required value="${esc(val('name'))}"></label>
      <div class="grid2">
        <label class="f"><span>Every (miles)</span><input name="interval_miles" inputmode="numeric" value="${val('interval_miles')}"></label>
        <label class="f"><span>Every (months)</span><input name="interval_months" inputmode="numeric" value="${val('interval_months')}"></label>
      </div>
      <div class="grid2">
        <label class="f"><span>First at (miles)</span><input name="first_miles" inputmode="numeric" value="${val('first_miles')}" placeholder="Optional"></label>
        <label class="f"><span>First at (months)</span><input name="first_months" inputmode="numeric" value="${val('first_months')}" placeholder="Optional"></label>
      </div>
      <div class="grid2">
        <label class="f"><span>Counting from (mi)</span><input name="base_miles" inputmode="numeric" value="${item ? val('base_miles') : c?.miles ?? ''}"></label>
        <label class="f"><span>Counting from (date)</span><input name="base_date" type="date" value="${item ? val('base_date') : today()}"></label>
      </div>
      <p class="hint">Whichever comes first. "First at" applies until the first service is logged. After that, intervals count from the last logged service.</p>
      <div class="btns">${item ? `<button type="button" class="btn danger" data-del>Delete</button>` : ''}<button class="btn">Save</button></div>
    </form>`,
    (el) => {
      $('form', el).onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const row = { name: f.get('name').trim() };
        for (const k of ['interval_miles', 'interval_months', 'first_miles', 'first_months', 'base_miles']) row[k] = int(f.get(k));
        row.base_date = f.get('base_date') || null;
        if (!row.interval_miles && !row.interval_months) return toast('Set miles or months');
        guard(async () => {
          if (item) await db.update('items', item.id, row);
          else await db.insert('items', { ...row, vehicle_id: vid, sort: itemsOf(vid).length });
          closeSheet();
          await reload();
          toast('Saved');
        }, $('button.btn:not(.danger)', el));
      };
      const del = $('[data-del]', el);
      if (del)
        del.onclick = () => {
          if (!confirm(`Delete "${item.name}"? Logged services are kept.`)) return;
          guard(async () => {
            await db.remove('items', item.id);
            closeSheet();
            await reload();
          });
        };
    },
  );
}

/* Log / edit a service */
async function compressImage(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * scale);
    cv.height = Math.round(bmp.height * scale);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.82));
  } catch {
    return file;
  }
}

function serviceSheet({ id, preselect = [] }) {
  const s = id ? S.data.services.find((x) => x.id === id) : null;
  const v = s ? S.data.vehicles.find((x) => x.id === s.vehicle_id) : vehicle();
  if (!v) return;
  const items = itemsOf(v.id);
  const sel = new Set(s ? s.item_ids : preselect);
  const c = currentOf(v.id);
  const shops = [...new Set(S.data.services.map((x) => x.shop).filter(Boolean))];
  let photo = null; // new Blob
  let removePhoto = false;
  openSheet(
    s ? 'Service' : `Log service · ${esc(v.name)}`,
    `<form>
      <label class="f"><span>What was done</span></label>
      <div class="chips">${items.map((i) => `<button type="button" class="chip ${sel.has(i.id) ? 'on' : ''}" data-id="${i.id}">${esc(i.name)}</button>`).join('')}</div>
      <div class="grid2">
        <label class="f"><span>Date</span><input name="date" type="date" required value="${s?.date || today()}"></label>
        <label class="f"><span>Miles</span><input name="miles" inputmode="numeric" value="${s?.miles ?? c?.miles ?? ''}"></label>
      </div>
      <div class="grid2">
        <label class="f"><span>Cost</span><input name="cost" inputmode="decimal" placeholder="$" value="${s?.cost ?? ''}"></label>
        <label class="f"><span>Shop</span><input name="shop" list="shops" value="${esc(s?.shop || '')}"></label>
      </div>
      <datalist id="shops">${shops.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <label class="f"><span>Notes</span><textarea name="notes" rows="2">${esc(s?.notes || '')}</textarea></label>
      <label class="f"><span>Receipt</span></label>
      <div class="photo"><img id="thumb" alt="" hidden><button type="button" class="btn ghost" id="pick">${ICON.cam} <span>${s?.photo_path ? 'Replace photo' : 'Add photo'}</span></button>${s?.photo_path ? `<button type="button" class="link small" id="rmphoto">Remove</button>` : ''}</div>
      <input type="file" id="file" accept="image/*" hidden>
      <div id="full"></div>
      <div class="btns">${s ? `<button type="button" class="btn danger" data-del>Delete</button>` : ''}<button class="btn" data-save>Save</button></div>
    </form>`,
    (el) => {
      $$('.chip', el).forEach(
        (b) =>
          (b.onclick = () => {
            const on = !sel.has(b.dataset.id);
            on ? sel.add(b.dataset.id) : sel.delete(b.dataset.id);
            b.classList.toggle('on', on);
            // Tire rotation goes with every oil change.
            const it = items.find((i) => i.id === b.dataset.id);
            if (on && /oil/i.test(it.name) && !/trans|diff/i.test(it.name)) {
              const rot = items.find((i) => /rotat/i.test(i.name));
              if (rot && !sel.has(rot.id)) {
                sel.add(rot.id);
                $(`.chip[data-id="${rot.id}"]`, el).classList.add('on');
              }
            }
          }),
      );
      const thumb = $('#thumb', el);
      if (s?.photo_path)
        db.photoUrl(s.photo_path).then((u) => {
          thumb.src = u;
          thumb.hidden = false;
          thumb.onclick = () => window.open(u, '_blank');
        }).catch(() => {});
      $('#pick', el).onclick = () => $('#file', el).click();
      $('#file', el).onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        photo = await compressImage(f);
        removePhoto = false;
        thumb.src = URL.createObjectURL(photo);
        thumb.hidden = false;
      };
      const rm = $('#rmphoto', el);
      if (rm)
        rm.onclick = () => {
          removePhoto = true;
          photo = null;
          thumb.hidden = true;
          rm.remove();
        };
      $('form', el).onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        if (!sel.size) return toast('Pick what was done');
        const row = {
          vehicle_id: v.id,
          date: f.get('date'),
          miles: int(f.get('miles')),
          cost: num(f.get('cost')),
          shop: f.get('shop').trim() || null,
          notes: f.get('notes').trim() || null,
          item_ids: [...sel],
        };
        guard(async () => {
          let saved = s ? await db.update('services', s.id, row) : (await db.insert('services', row))[0];
          if (photo) {
            const path = `${S.user.id}/${saved.id}-${Date.now()}.jpg`;
            await db.upload(path, photo);
            if (saved.photo_path) await db.removePhotos([saved.photo_path]);
            saved = await db.update('services', saved.id, { photo_path: path });
          } else if (removePhoto && saved.photo_path) {
            await db.removePhotos([saved.photo_path]);
            await db.update('services', saved.id, { photo_path: null });
          }
          // A service at higher miles than the last reading also updates the odometer.
          const cur = currentOf(v.id);
          if (row.miles != null && (!cur || row.miles > cur.miles)) await db.insert('odometer', { vehicle_id: v.id, miles: row.miles, date: row.date });
          closeSheet();
          await reload();
          toast('Service saved');
        }, $('[data-save]', el));
      };
      const del = $('[data-del]', el);
      if (del)
        del.onclick = () => {
          if (!confirm('Delete this service record and its receipt photo?')) return;
          guard(async () => {
            if (s.photo_path) await db.removePhotos([s.photo_path]);
            await db.remove('services', s.id);
            closeSheet();
            await reload();
          });
        };
    },
  );
}

/* Vehicles */
function vinField(value = '') {
  return `<label class="f"><span>VIN</span><div class="inline"><input name="vin" maxlength="17" autocapitalize="characters" value="${esc(value)}"><button type="button" class="btn ghost" data-decode>Decode</button></div></label>`;
}
function bindDecode(el, onResult) {
  $('[data-decode]', el).onclick = (e) => {
    const vin = $('[name=vin]', el).value.trim().toUpperCase();
    if (vin.length !== 17) return toast('VIN must be 17 characters');
    guard(async () => {
      const d = await decodeVin(vin);
      if (!d.valid) return toast('VIN not found');
      for (const k of ['year', 'make', 'model', 'trim', 'engine']) {
        const inp = $(`[name=${k}]`, el);
        if (inp && d[k]) inp.value = d[k];
      }
      onResult?.(d);
      toast([d.year, d.make, d.model, d.engine].filter(Boolean).join(' '));
    }, e.currentTarget);
  };
}
const vehicleFields = (v = {}) => `
  <label class="f"><span>Name</span><input name="name" required value="${esc(v.name || '')}" placeholder="e.g. F-150"></label>
  ${vinField(v.vin || '')}
  <div class="grid2">
    <label class="f"><span>Year</span><input name="year" inputmode="numeric" value="${v.year ?? ''}"></label>
    <label class="f"><span>Make</span><input name="make" value="${esc(v.make || '')}"></label>
    <label class="f"><span>Model</span><input name="model" value="${esc(v.model || '')}"></label>
    <label class="f"><span>Trim</span><input name="trim" value="${esc(v.trim || '')}"></label>
  </div>
  <label class="f"><span>Engine</span><input name="engine" value="${esc(v.engine || '')}"></label>`;
const readVehicle = (f) => ({
  name: f.get('name').trim(),
  vin: f.get('vin').trim().toUpperCase() || null,
  year: int(f.get('year')),
  make: f.get('make').trim() || null,
  model: f.get('model').trim() || null,
  trim: f.get('trim').trim() || null,
  engine: f.get('engine').trim() || null,
});

function addVehicleSheet() {
  let decoded = {};
  openSheet(
    'Add vehicle',
    `<form>${vehicleFields()}
      <div class="grid2">
        <label class="f"><span>Current miles</span><input name="miles" inputmode="numeric" required></label>
        <label class="f"><span>Purchased</span><input name="purchase_date" type="date"></label>
      </div>
      <p class="hint">Standard service items are added for you. Edit them anytime.</p>
      <button class="btn wide" style="margin-top:16px">Add</button>
    </form>`,
    (el) => {
      bindDecode(el, (d) => {
        decoded = d;
        const name = $('[name=name]', el);
        if (!name.value) name.value = d.model || '';
      });
      $('form', el).onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const miles = int(f.get('miles'));
        const date = today();
        guard(async () => {
          const [veh] = await db.insert('vehicles', { ...readVehicle(f), purchase_date: f.get('purchase_date') || null });
          await db.insert('odometer', { vehicle_id: veh.id, miles, date });
          const tpl = defaultItems({ engine: veh.engine || '', drive: decoded.drive || '', turbo: decoded.turbo, miles });
          // A new vehicle counts from 0 so first services land on round numbers.
          const base = miles < 1000 ? 0 : miles;
          await db.insert('items', tpl.map((t) => ({ ...t, vehicle_id: veh.id, base_miles: base, base_date: date })));
          setVid(veh.id);
          closeSheet();
          S.tab = 'due';
          await reload();
        }, $('button.btn:not(.ghost)', el));
      };
    },
  );
}

function vehicleSheet(id) {
  const v = S.data.vehicles.find((x) => x.id === id);
  const items = itemsOf(id);
  openSheet(
    esc(v.name),
    `<form>${vehicleFields(v)}
      <label class="f"><span>Purchased</span><input name="purchase_date" type="date" value="${v.purchase_date || ''}"></label>
      <button class="btn wide" style="margin-top:16px">Save</button>
    </form>
    <h2>Service items</h2>
    <div class="card list">${items
      .map((i) => {
        const every = [i.interval_miles ? `${n(i.interval_miles)} mi` : '', i.interval_months ? `${i.interval_months} mo` : ''].filter(Boolean).join(' / ');
        return `<button class="row plain" data-edit-item="${i.id}"><span class="grow"><div class="t">${esc(i.name)}</div><div class="s num">Every ${every}</div></span>${ICON.chev}</button>`;
      })
      .join('')}
      <button class="row plain link" data-add-item>${ICON.plus}<span class="grow">Add item</span></button>
    </div>
    <div class="btns"><button class="btn ghost" data-archive>${v.archived ? 'Unarchive' : 'Archive'}</button><button class="btn danger" data-delete>Delete</button></div>
    <p class="hint">Archive hides the vehicle and stops reminders but keeps its history. Delete removes everything.</p>`,
    (el) => {
      bindDecode(el);
      $('form', el).onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        guard(async () => {
          await db.update('vehicles', id, { ...readVehicle(f), purchase_date: f.get('purchase_date') || null });
          closeSheet();
          await reload();
          toast('Saved');
        }, $('form button.btn:not(.ghost)', el));
      };
      $$('[data-edit-item]', el).forEach((b) => (b.onclick = () => itemEditSheet(id, b.dataset.editItem)));
      $('[data-add-item]', el).onclick = () => itemEditSheet(id);
      $('[data-archive]', el).onclick = () =>
        guard(async () => {
          await db.update('vehicles', id, { archived: !v.archived });
          closeSheet();
          await reload();
          toast(v.archived ? 'Restored' : 'Archived');
        });
      $('[data-delete]', el).onclick = () => {
        if (!confirm(`Delete ${v.name} and all its history and receipts? This can't be undone.`)) return;
        guard(async () => {
          const photos = S.data.services.filter((s) => s.vehicle_id === id && s.photo_path).map((s) => s.photo_path);
          await db.removePhotos(photos);
          await db.remove('vehicles', id);
          closeSheet();
          await reload();
          toast('Deleted');
        });
      };
    },
  );
}

/* ---------- Push notifications ---------- */

const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}
async function refreshPushState() {
  const sub = $('#push-sub');
  const btn = $('#push-btn');
  if (!sub) return;
  const set = (text, label, fn) => {
    sub.textContent = text;
    btn.hidden = !label;
    btn.textContent = label || '';
    btn.onclick = fn;
  };
  if (!pushSupported()) return set('Install the app to your home screen first.');
  if (Notification.permission === 'denied') return set('Blocked. Allow notifications in phone settings.');
  const reg = await navigator.serviceWorker.ready;
  const cur = await reg.pushManager.getSubscription();
  if (cur && Notification.permission === 'granted') {
    set('On. Checked daily.', 'Test', () => reg.showNotification('Car Care', { body: 'Notifications are working.', icon: 'icons/icon-192.png', badge: 'icons/badge.png' }));
  } else {
    set('Off', 'Turn on', () =>
      guard(async () => {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') return refreshPushState();
        const key = await db.vapidKey();
        if (!key) throw new Error('Reminders are still being set up. Try again later.');
        const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
        await db.savePush(s);
        toast('Reminders on');
        refreshPushState();
      }, btn),
    );
  }
}
async function resyncPush() {
  // Keep the saved subscription fresh (it can rotate).
  if (!pushSupported() || Notification.permission !== 'granted' || db.demo) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const s = await reg.pushManager.getSubscription();
    if (s) await db.savePush(s);
  } catch {}
}

/* ---------- Deep links (#v=, #odo=, #log) ---------- */

function handleHash() {
  const h = location.hash.slice(1);
  if (!h || !S.user) return;
  const [k, val] = h.split('=');
  history.replaceState(null, '', location.pathname + location.search);
  if (val && S.data.vehicles.some((v) => v.id === val)) setVid(val);
  S.tab = 'due';
  render();
  if (k === 'odo') odoSheet();
  else if (k === 'log') serviceSheet({});
}

/* ---------- Start ---------- */

$$('#tabs button').forEach(
  (b) =>
    (b.onclick = () => {
      S.tab = b.dataset.tab;
      try {
        localStorage.setItem('tab', S.tab);
      } catch {}
      render();
      window.scrollTo(0, 0);
    }),
);

async function seedDemo() {
  const [car] = await db.insert('vehicles', { name: 'Demo truck', year: 2026, make: 'Ford', model: 'F-150', engine: '5.0L V8', purchase_date: '2026-06-01' });
  const start = '2026-06-01';
  await db.insert('odometer', [
    { vehicle_id: car.id, miles: 12, date: start },
    { vehicle_id: car.id, miles: 2900, date: '2026-09-01' },
    { vehicle_id: car.id, miles: 5150, date: today() },
  ]);
  await db.insert('items', defaultItems({ engine: '5.0L V8', drive: '4WD', miles: 12 }).map((t) => ({ ...t, vehicle_id: car.id, base_miles: 12, base_date: start })));
}

async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  S.user = await db.user();
  db.onAuth(async (u) => {
    const changed = (u?.id || null) !== (S.user?.id || null);
    S.user = u;
    if (changed) {
      if (u) await reload();
      else render();
    }
  });
  if (S.user) {
    try {
      S.data = await db.loadAll();
      if (db.demo && !S.data.vehicles.length) {
        await seedDemo();
        S.data = await db.loadAll();
      }
    } catch (e) {
      toast(e.message);
    }
  }
  render();
  handleHash();
  resyncPush();
}
window.addEventListener('hashchange', handleHash);
start();
