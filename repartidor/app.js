// ============ APP DEL REPARTIDOR ============
import { db, auth, docs, applyTheme, configured, $, esc, money, toast, ST, errText, ago, modal, closeModal, waSheet } from '../shared/lib.js?v=12';

const S = { me: null, orders: [], gps: null, last: null, lastSent: 0, wake: null, mode: 'login' };
const stName = (s) => (ST.find((x) => x[0] === s) || [0, s])[1];

function authView(msg = '') {
  const reg = S.mode === 'registro';
  $('#app').innerHTML = `<div class="auth"><h1 style="font-size:44px">REPARTIDOR</h1><p class="mute">${reg ? 'Creá tu cuenta. El local tiene que aprobarla antes de que puedas repartir.' : 'Entrá con tu cuenta.'}</p>
  <form id="auth">${reg ? `<label class="f">Nombre<input name="name" required maxlength="60"></label><label class="f">Teléfono<input name="phone" inputmode="tel" maxlength="30"></label>` : ''}
  <label class="f">Correo<input name="email" type="email" required autocomplete="username"></label><label class="f">Contraseña${reg ? ' (mínimo 6 caracteres)' : ''}<input name="pass" type="password" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
  <button class="btn" style="width:100%;margin-top:16px" type="submit">${reg ? 'Crear cuenta' : 'Entrar'}</button></form>
  <button class="btn ghost" style="width:100%;margin-top:10px" data-act="mode">${reg ? 'Ya tengo cuenta' : 'Soy nuevo, crear cuenta'}</button>${msg ? `<div class="warn">${esc(msg)}</div>` : ''}</div>`;
}
async function boot() {
  if (!configured) { $('#app').innerHTML = `<div class="auth"><div class="empty">Falta configurar <b>shared/config.js</b>.</div></div>`; return; }
  const user = await new Promise((res) => { const off = auth.onAuthStateChanged((u) => { off(); res(u); }); });
  if (!user || user.isAnonymous) { authView(); return; }
  let snap = await db.collection('profiles').doc(user.uid).get().catch(() => null);
  if ((!snap || !snap.exists) && S.pending) { await db.collection('profiles').doc(user.uid).set({ role: 'driver', active: false, ...S.pending, created_at: Date.now() }); snap = await db.collection('profiles').doc(user.uid).get(); }
  if (!snap || !snap.exists) { authView('No se encontró tu perfil. Pedile al local que revise tu cuenta.'); return; }
  const prof = { id: user.uid, ...snap.data() };
  S.me = prof;
  if (!prof.active) { $('#app').innerHTML = `<div class="auth"><h1 style="font-size:40px">CASI LISTO</h1><div class="warn">Hola ${esc(prof.name)}. Tu cuenta está esperando la aprobación del local. Cuando te aprueben, volvé a abrir esta página.</div><button class="btn ghost" style="width:100%;margin-top:14px" data-act="logout">Salir</button></div>`; return; }
  db.collection('settings').doc('store').get().then((d) => { S.settings = d.exists ? d.data() : {}; applyTheme(S.settings); }).catch(() => {});
  subscribe();
}
// Dos consultas: pedidos listos para salir y los que llevo yo
let A = [], B = [], rt;
function merge() { const m = new Map(); [...A, ...B].forEach((o) => m.set(o.id, o)); S.orders = [...m.values()].filter((o) => ['listo', 'camino', 'llego'].includes(o.status)).sort((x, y) => (x.created_at || 0) - (y.created_at || 0)); clearTimeout(rt); rt = setTimeout(() => { render(); syncGps(); }, 150); }
function subscribe() {
  const fail = (e) => toast(errText(e));
  db.collection('orders').where('status', '==', 'listo').onSnapshot((q) => { A = docs(q); merge(); }, fail);
  db.collection('orders').where('driver_id', '==', S.me.id).onSnapshot((q) => { B = docs(q); merge(); }, fail);
}
const mineActive = () => S.orders.filter((o) => ['camino', 'llego'].includes(o.status) && o.driver_id === S.me.id);

// ---------- GPS ----------
// Mientras lleva pedidos, comparte su ubicación cada minuto (o al moverse más de 150 m)
function syncGps() {
  const need = mineActive().length > 0;
  if (need && !S.gps && navigator.geolocation) {
    S.gps = navigator.geolocation.watchPosition((p) => { S.last = [p.coords.latitude, p.coords.longitude]; maybeSend(); renderGps(); }, (err) => { renderGps(err.code === 1 ? 'Diste “no permitir” a la ubicación. Activala en los ajustes del navegador.' : 'No se pudo leer el GPS.'); }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
    keepAwake();
  } else if (!need && S.gps) { navigator.geolocation.clearWatch(S.gps); S.gps = null; if (S.wake) { S.wake.release().catch(() => {}); S.wake = null; } }
}
let sentAt = null;
async function maybeSend(force) {
  if (!S.last) return; const now = Date.now();
  if (!force && now - S.lastSent < 60000) return;
  S.lastSent = now;
  for (const o of mineActive()) { await db.collection('orders').doc(o.id).update({ driver_lat: S.last[0], driver_lng: S.last[1], driver_at: Date.now() }).catch(() => {}); }
  sentAt = now; renderGps();
}
setInterval(() => maybeSend(), 20000);
async function keepAwake() { try { if ('wakeLock' in navigator) { S.wake = await navigator.wakeLock.request('screen'); } } catch (e) { /* no disponible */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.gps && !S.wake) keepAwake(); });
function renderGps(err) {
  const el = $('#gps'); if (!el) return;
  if (!mineActive().length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="warn">${err ? esc(err) : S.last ? `Compartiendo tu ubicación con el cliente y el local${sentAt ? ` · enviada ${esc(ago(sentAt))}` : ''}. Mantené esta página abierta y la pantalla encendida.` : 'Buscando señal de GPS…'}</div>`;
}

// ---------- vista ----------
function render() {
  const os = S.orders.filter((o) => o.status === 'listo' || o.driver_id === S.me.id);
  $('#app').innerHTML = `<div class="app"><div style="display:flex;justify-content:space-between;align-items:flex-end;gap:10px;margin-top:20px"><h1 style="font-size:40px">ENTREGAS</h1><button class="btn ghost sm" data-act="logout">${esc(S.me.name || 'Salir')} · salir</button></div>
  <p class="mute" style="margin:4px 0 0">${os.filter((o) => o.status === 'listo').length} listos para salir · ${mineActive().length} en tu ruta</p><div id="gps"></div>
  <div class="rows">${os.length ? os.map((o) => {
    const a = o.address || {}, p = o.pay || {}; const nx = o.status === 'listo' ? ['camino', 'Salí con el pedido'] : o.status === 'camino' ? ['llego', 'Llegué'] : ['entregado', 'Entregado'];
    const nav = Number.isFinite(o.lat) ? `https://waze.com/ul?ll=${o.lat},${o.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(a.senas || '')}`;
    const cash = Number(p.cash) ? ` · paga con ${money(p.cash)} · vuelto ${money(Number(p.cash) - o.total)}` : '';
    return `<div class="oc" style="--c:${o.status === 'listo' ? '#3DDC97' : '#FFC531'}"><div class="h"><b>#${esc(o.num)} · ${esc(stName(o.status))}</b><b style="color:var(--ye)">${money(o.total)}</b></div>
    <div class="h" style="gap:8px"><b>${esc(o.customer && o.customer.name)}</b><button class="btn sm wa" data-act="wa" data-id="${esc(o.id)}">WhatsApp</button></div><span>Tel: ${esc(o.customer && o.customer.phone)}</span>${o.zone ? `<span class="pill" style="align-self:flex-start">${esc(o.zone)}</span>` : ''}
    <span><b>Señas:</b> ${esc(a.senas)}</span>${a.tipo || a.numero || a.color || a.cond ? `<span class="mute">${esc([a.tipo, a.numero, a.color, a.cond].filter(Boolean).join(' · '))}</span>` : ''}${a.instr ? `<span><b>Instrucciones:</b> ${esc(a.instr)}</span>` : ''}${a.contacto ? `<span class="mute">Recibe: ${esc(a.contacto)}</span>` : ''}
    <ul>${(o.items || []).map((i) => `<li>${esc(i.qty)}× ${esc(i.name)}</li>`).join('')}</ul>
    <span class="pill">${esc(p.method)}${esc(cash)}</span>
    <div class="acts"><a class="btn ghost sm" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${esc(nav)}" target="_blank" rel="noopener">Abrir en Waze</a><button class="btn sm" data-act="go" data-id="${esc(o.id)}" data-s="${nx[0]}">${nx[1]}</button></div></div>`;
  }).join('') : '<div class="empty">No hay pedidos listos para entregar.</div>'}</div></div>`;
  renderGps();
}

document.addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act;
  if (a === 'close') { closeModal(); return; }
  if (a === 'wa') { const o = S.orders.find((x) => x.id === t.dataset.id); if (o) modal(waSheet(o, 'driver', S.settings || {}, S.me && S.me.name)); return; }
  if (a === 'mode') { S.mode = S.mode === 'login' ? 'registro' : 'login'; authView(); }
  else if (a === 'logout') { await auth.signOut(); location.reload(); }
  else if (a === 'go') {
    t.disabled = true;
    const st = t.dataset.s, ref = db.collection('orders').doc(t.dataset.id);
    try {
      await db.runTransaction(async (tx) => {
        const d = await tx.get(ref); const o = d.data() || {};
        const ok = (st === 'camino' && o.status === 'listo') || (o.driver_id === S.me.id && ((st === 'llego' && o.status === 'camino') || (st === 'entregado' && ['camino', 'llego'].includes(o.status))));
        if (!ok) throw new Error('tomado');
        const u = { status: st, ['times.' + st]: Date.now() };
        if (st === 'camino') { u.driver_id = S.me.id; u.driver_name = S.me.name || 'Repartidor'; }
        tx.update(ref, u);
      });
      if (st === 'camino') setTimeout(() => maybeSend(true), 800);
    } catch (err) { toast(String(err.message).includes('tomado') ? 'Otro repartidor ya tomó este pedido.' : errText(err)); t.disabled = false; }
  }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target; if (f.id !== 'auth') return;
  const email = f.email.value.trim(), password = f.pass.value;
  if (S.mode === 'registro') {
    S.pending = { name: f.name.value.trim().slice(0, 60), phone: f.phone.value.trim().slice(0, 30) };
    try { await auth.createUserWithEmailAndPassword(email, password); } catch (error) { authView(errText(error)); return; }
  } else {
    try { await auth.signInWithEmailAndPassword(email, password); } catch (error) { authView(errText(error)); return; }
  }
  boot();
});
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
