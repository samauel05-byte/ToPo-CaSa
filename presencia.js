/* Presencia en línea: envía una señal cada 20 s y muestra quién más está conectado. */
(function () {
  'use strict';
  const API = '/api/presencia', CADA = 20000;
  let caja = null, ultimo = '', timer = null, quien = null;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const yo = () => (typeof CUR !== 'undefined' && CUR) ? CUR : null;
  const modulo = () => { const h = location.hash.slice(1); const m = (typeof MODS !== 'undefined' ? MODS : []).find(x => x[0] === h); return m ? m[1] : 'Panel' };

  function crear() {
    if (caja) return;
    const who = document.getElementById('who'); if (!who) return;
    caja = document.createElement('div'); caja.id = 'pres'; caja.className = 'pres'; caja.setAttribute('aria-live', 'polite');
    who.parentNode.insertBefore(caja, who);
  }
  const hora = t => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  function pintar(d) {
    const u = yo(); if (!u || u.rol !== 'Administrador') { if (caja) { caja.remove(); caja = null; ultimo = '' } return }
    crear(); if (!caja) return;
    const lista = d.en_linea || [], ev = (d.eventos || []).slice(0, 8);
    const html = `<div class="ph"><span class="pd"></span><b>En línea ahora</b><span class="pn">${lista.length}</span></div>` +
      (lista.length ? `<ul>${lista.map(x => `<li><span class="pd"></span><span class="pt"><b>${esc(x.n || x.u)}${x.u === u.u ? ' (tú)' : ''}</b><small>${esc(x.rol)}${x.mod ? ' · ' + esc(x.mod) : ''} · entró ${hora(x.desde)}</small></span></li>`).join('')}</ul>` : '<p class="sm muted">Nadie conectado.</p>') +
      (ev.length ? `<div class="ph" style="margin-top:10px"><b>Actividad reciente</b></div><ul class="pev">${ev.map(x => `<li><span class="pt"><b>${esc(x.n || x.u)}</b><small>${x.tipo === 'entró' ? 'Entró' : 'Salió'} a las ${hora(x.t)}</small></span></li>`).join('')}</ul>` : '');
    if (html !== ultimo) { caja.innerHTML = html; ultimo = html }
  }
  async function latido(bye) {
    const u = yo();
    if (u) quien = u.u;
    if (!u) { if (quien) { const b = JSON.stringify({ u: quien, bye: true }); quien = null; try { fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b, keepalive: true }) } catch (e) { } } if (caja) { caja.remove(); caja = null; ultimo = '' } return }
    if (!bye && document.hidden) return;
    try {
      const body = JSON.stringify({ u: u.u, n: u.n, rol: u.rol, mod: modulo(), bye: !!bye });
      if (bye && navigator.sendBeacon) return navigator.sendBeacon(API, new Blob([body], { type: 'application/json' }));
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      if (!r.ok) throw 0; pintar(await r.json());
    } catch (e) { if (caja) { caja.innerHTML = '<p class="sm muted">Presencia sin conexión.</p>'; ultimo = '' } }
  }
  function iniciar() {
    if (timer) return; timer = setInterval(() => latido(), CADA);
    window.addEventListener('hashchange', () => latido());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) latido() });
    window.addEventListener('pagehide', () => latido(true));
    setInterval(() => { const u = yo(); if (u && u.rol === 'Administrador' && !caja) latido(); if (!u && (caja || quien)) latido() }, 1500);
  }
  window.Presencia = { latido };
  iniciar();
})();
