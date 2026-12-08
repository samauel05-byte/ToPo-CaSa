/* Yerleny · asistente de IA de ToPo-CaSa (cliente).
   Conversa con /api/yerleny (la clave de IA vive en el servidor) y ejecuta sus herramientas
   sobre los datos de este navegador, respetando el rol de quien inició sesión. */
(function () {
  'use strict';
  const API = '/api/yerleny', MAXLOOP = 8;
  let hist = [], ui = [], busy = false, isOpen = false, user = null, code = '';
  const pend = new Map();
  const $y = s => document.querySelector(s);

  /* ---------- utilidades ---------- */
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const okDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00'));
  const okTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const pick = (val, list) => { const n = norm(val); return list.find(x => norm(x) === n) || list.find(x => norm(x).includes(n) || (n.length > 3 && n.includes(norm(x)))) };
  const findP = id => { const n = norm(id).replace(/\s/g, ''); return S.P.find(p => norm(p.id) === n) || (/^\d{1,3}$/.test(n) ? S.P.find(p => p.id.endsWith('-' + n.padStart(3, '0'))) : null) };
  const findS = id => { const n = norm(id).replace(/\s/g, ''); return S.SAL.find(s => norm(s.id) === n) || (/^\d{3}$/.test(n) ? S.SAL.find(s => s.id === 'SAL-' + n) : null) };
  const findE = id => { const n = norm(id).replace(/\s/g, ''); return S.EQ.find(e => norm(e.id) === n) };
  const brigOf = v => { if (v == null || v === '') return { v: '' }; if (/^sin asignar$/i.test(String(v).trim())) return { v: '' }; const b = pick(v, S.cat.brig); return b ? { v: b } : { err: `Brigada «${v}» no existe. Disponibles: ${S.cat.brig.join(', ')}.` } };
  const slimObj = o => { const r = {}; for (const k in o) { const x = o[k]; if (k === 'url' || k === 'blob') continue; if (x == null || typeof x !== 'object') r[k] = x; else if (Array.isArray(x) && x.length <= 6 && x.every(i => typeof i !== 'object')) r[k] = x } return r };
  const good = (text, act) => ({ ok: true, text, act }), bad = (text, act) => ({ ok: false, text, act });
  const done = () => { render() };

  const PERM = { crear_proyecto: 'p-new', editar_proyecto: 'p-edit', cambiar_estado_proyecto: 'p-next', eliminar_proyecto: 'p-del', programar_salida: 's-new', gestionar_salida: 's-conf', gestionar_equipo: 'e-lend' };
  const MODS_OF = { proyectos: 'proyectos', salidas: 'programacion', equipos: 'equipos', personal: 'personal', libretas: 'campo', planos: 'gabinete', documentos: 'archivo' };

  /* ---------- confirmación en el chat ---------- */
  function confirmar(texto) {
    return new Promise(res => { const id = 'c' + Date.now() + Math.random().toString(36).slice(2, 6); pend.set(id, res); ui.push({ k: 'c', id, t: texto, st: 'p' }); paint(true) });
  }

  /* ---------- herramientas ---------- */
  const T = {
    consultar({ modulo, filtro }) {
      if (modulo === 'resumen') {
        const cnt = (arr, f) => arr.reduce((a, x) => (a[f(x)] = (a[f(x)] || 0) + 1, a), {});
        return good(JSON.stringify({
          hoy: plus(0), proyectos_por_estado: cnt(S.P, p => p.estado), salidas_hoy: S.SAL.filter(s => s.fecha === plus(0)).length,
          salidas_por_estado: cnt(S.SAL, s => s.estado), equipos_por_estado: cnt(S.EQ, e => e.estado),
          calibraciones_vencidas: S.EQ.filter(e => daysTo(e.cal) < 0).map(e => e.id), alertas: alertas().map(a => `${a.t} — ${a.d}`).slice(0, 12)
        }));
      }
      const m = MODS_OF[modulo]; if (!m) return bad('Módulo desconocido.');
      if (!allowed(m)) return bad(`Tu rol (${CUR.rol}) no tiene acceso a ${modulo}.`);
      const costos = allowed('costos');
      const map = {
        proyectos: () => S.P.map(p => ({ id: p.id, tipo: p.tipo, cliente: p.cliente, ubicacion: p.ubic, parcela: p.parcela, brigada: p.brig || 'Sin asignar', urgencia: p.urg, entrega: p.entrega, estado: p.estado, observaciones: p.obs, ...(costos ? { presupuesto: p.pres } : {}) })),
        salidas: () => S.SAL.map(s => ({ id: s.id, proyecto: s.p, fecha: s.fecha, hora: s.hora, brigada: s.brig, estado: s.estado, ruta: s.ruta, vehiculo: s.veh, instrumentos: s.inst, personal: s.equipo, ...(costos ? { viaticos: s.via } : {}) })),
        equipos: () => S.EQ.map(e => ({ id: e.id, nombre: e.nom, categoria: e.cat, estado: e.estado, responsable: e.resp, calibracion: e.cal, dias_para_calibracion: daysTo(e.cal) })),
        personal: () => S.PER.map(slimObj),
        libretas: () => S.LIB.map((l, i) => ({ indice: i, proyecto: l.p, archivo: l.arch, fecha: l.fecha, validada: !!l.ok, puntos: l.pts.length })),
        planos: () => S.PL.map(slimObj),
        documentos: () => S.DOC.map(slimObj)
      };
      let rows = map[modulo](); const f = norm(filtro || '');
      if (f) rows = rows.filter(r => norm(JSON.stringify(r)).includes(f));
      const total = rows.length; rows = rows.slice(0, 40);
      return good(JSON.stringify({ total, mostrados: rows.length, datos: rows }).slice(0, 14000));
    },

    ir_a({ modulo }) {
      if (!allowed(modulo)) return bad(`Tu rol (${CUR.rol}) no tiene acceso a ese módulo.`);
      location.hash = modulo; return good(`Abierto: ${modulo}.`, `Abrí «${modulo}»`);
    },

    crear_proyecto(a) {
      if (!a.cliente || !String(a.cliente).trim()) return bad('Falta el nombre del cliente.');
      let tipo = S.cat.tipos[0]; if (a.tipo) { tipo = pick(a.tipo, S.cat.tipos); if (!tipo) return bad(`Tipo «${a.tipo}» no existe. Tipos: ${S.cat.tipos.join('; ')}.`) }
      let ubic = 'Por definir'; if (a.ubicacion) { ubic = pick(a.ubicacion, S.cat.ubic) || String(a.ubicacion).trim(); if (!S.cat.ubic.includes(ubic)) S.cat.ubic.push(ubic) }
      const b = brigOf(a.brigada); if (b.err) return bad(b.err);
      const urg = a.urgencia ? pick(a.urgencia, ['Alta', 'Media', 'Normal', 'Baja']) : 'Normal'; if (!urg) return bad('Urgencia inválida (Alta, Media, Normal o Baja).');
      const entrega = a.entrega || plus(14); if (!okDate(entrega)) return bad('La fecha de entrega debe ser AAAA-MM-DD.');
      const id = nextId();
      S.P.push({ id, tipo, cliente: String(a.cliente).trim(), ubic, parcela: a.parcela || '', coord: 'Por definir en reconocimiento', brig: b.v, urg, entrega, pres: Math.max(0, +a.presupuesto || 0), obs: a.observaciones || '', estado: 'Solicitado', docs: [], horas: 0, c: [0, 0, 0, 0], fact: 'Sin presupuesto' });
      S.sel.p = id; log('Solicitudes', `Registró la solicitud ${id} (vía Yerleny)`); done();
      return good(`Creado ${id} para ${a.cliente} (${tipo}, entrega ${entrega}).`, `Creé la solicitud ${id}`);
    },

    editar_proyecto(a) {
      const p = findP(a.id); if (!p) return bad(`No existe el proyecto «${a.id}».`);
      const ch = {};
      if (a.cliente) ch.cliente = String(a.cliente).trim();
      if (a.tipo) { const t = pick(a.tipo, S.cat.tipos); if (!t) return bad(`Tipo «${a.tipo}» no existe. Tipos: ${S.cat.tipos.join('; ')}.`); ch.tipo = t }
      if (a.ubicacion) { const u = pick(a.ubicacion, S.cat.ubic) || String(a.ubicacion).trim(); if (!S.cat.ubic.includes(u)) S.cat.ubic.push(u); ch.ubic = u }
      if (a.parcela != null && a.parcela !== '') ch.parcela = String(a.parcela);
      if (a.brigada != null && a.brigada !== '') { const b = brigOf(a.brigada); if (b.err) return bad(b.err); ch.brig = b.v }
      if (a.urgencia) { const u = pick(a.urgencia, ['Alta', 'Media', 'Normal', 'Baja']); if (!u) return bad('Urgencia inválida.'); ch.urg = u }
      if (a.entrega) { if (!okDate(a.entrega)) return bad('La fecha debe ser AAAA-MM-DD.'); ch.entrega = a.entrega }
      if (a.presupuesto != null) ch.pres = Math.max(0, +a.presupuesto || 0);
      if (a.observaciones != null && a.observaciones !== '') ch.obs = String(a.observaciones);
      if (!Object.keys(ch).length) return bad('No indicaste qué cambiar.');
      Object.assign(p, ch); S.sel.p = p.id; log('Solicitudes', `Editó ${p.id} (vía Yerleny)`); done();
      return good(`Actualizado ${p.id}: ${Object.keys(ch).join(', ')}.`, `Edité ${p.id}`);
    },

    cambiar_estado_proyecto({ id, estado }) {
      const p = findP(id); if (!p) return bad(`No existe el proyecto «${id}».`);
      let nuevo = estado; if (!nuevo) { const i = ESTADOS.indexOf(p.estado); if (i >= ESTADOS.length - 1) return bad(`${p.id} ya está entregado.`); nuevo = ESTADOS[i + 1] }
      if (!ESTADOS.includes(nuevo)) return bad(`Estado inválido. Opciones: ${ESTADOS.join(', ')}.`);
      if (nuevo === p.estado) return bad(`${p.id} ya está en «${nuevo}».`);
      p.estado = nuevo; S.sel.p = p.id; log('Solicitudes', `Cambió ${p.id} a «${nuevo}» (vía Yerleny)`); done();
      return good(`${p.id} ahora está «${nuevo}».`, `${p.id} → ${nuevo}`);
    },

    async eliminar_proyecto({ id }) {
      const p = findP(id); if (!p) return bad(`No existe el proyecto «${id}».`);
      const si = await confirmar(`¿Eliminar ${p.id} (${p.cliente}) con sus salidas, libretas, planos y documentos? No se puede deshacer.`);
      if (!si) return bad('El usuario no confirmó: no se eliminó nada.', `Cancelado: no eliminé ${p.id}`);
      S.P = S.P.filter(x => x !== p); S.SAL = S.SAL.filter(x => x.p !== p.id); S.LIB = S.LIB.filter(x => x.p !== p.id); S.PL = S.PL.filter(x => x.p !== p.id); S.DOC = S.DOC.filter(x => x.p !== p.id);
      S.sel.p = S.P[0]?.id || null; S.lib = 0; log('Solicitudes', `Eliminó el proyecto ${p.id} (vía Yerleny)`); done();
      return good(`Eliminado ${p.id}.`, `Eliminé ${p.id}`);
    },

    programar_salida(a) {
      const p = findP(a.proyecto); if (!p) return bad(`No existe el proyecto «${a.proyecto}».`);
      if (p.estado === 'Entregado') return bad(`${p.id} ya está entregado.`);
      const b = brigOf(a.brigada); if (b.err || !b.v) return bad(b.err || 'Indica la brigada.');
      if (!okDate(a.fecha || '')) return bad('La fecha debe ser AAAA-MM-DD.');
      if (a.fecha < plus(0)) return bad('La fecha ya pasó.');
      const hora = a.hora || '07:00'; if (!okTime(hora)) return bad('La hora debe ser HH:MM.');
      const n = Math.max(100, ...S.SAL.map(s => +String(s.id).replace(/\D/g, '') || 0)) + 1, id = 'SAL-' + n;
      const per = S.PER.filter(x => x.brig === b.v).map(x => x.n);
      S.SAL.push({ id, p: p.id, brig: b.v, fecha: a.fecha, hora, veh: a.vehiculo || 'Pickup 4×4 · ficha V-02', inst: a.instrumentos || 'Estación total + GNSS RTK', via: Math.max(0, +a.viaticos || 150), ruta: a.ruta || 'Base → sitio', equipo: per.length ? per : ['Por asignar'], estado: 'Pendiente' });
      p.brig = b.v; if (ESTADOS.indexOf(p.estado) < 2) p.estado = 'Programado';
      log('Programación', `Asignó ${b.v} a ${p.id} (${id}, vía Yerleny)`); done();
      return good(`Salida ${id} programada para ${p.id}: ${b.v}, ${a.fecha} ${hora}.`, `Programé ${id} (${a.fecha} ${hora})`);
    },

    async gestionar_salida({ id, accion, fecha, hora }) {
      const s = findS(id); if (!s) return bad(`No existe la salida «${id}».`);
      if (accion === 'confirmar') { if (s.estado === 'Completada') return bad('Ya está completada.'); s.estado = 'Confirmada'; const p = proj(s.p); if (p && ESTADOS.indexOf(p.estado) < 3) p.estado = 'En campo'; log('Programación', `Confirmó la salida ${s.id} (vía Yerleny)`); done(); return good(`${s.id} confirmada.`, `Confirmé ${s.id}`) }
      if (accion === 'completar') { s.estado = 'Completada'; const p = proj(s.p); if (p && ESTADOS.indexOf(p.estado) < 4) p.estado = 'En gabinete'; log('Programación', `Completó la salida ${s.id} (vía Yerleny)`); done(); return good(`${s.id} completada.`, `Completé ${s.id}`) }
      if (accion === 'reprogramar') {
        if (s.estado === 'Completada') return bad('No se puede reprogramar una salida completada.');
        if (!fecha && !hora) return bad('Indica la nueva fecha y/o hora.');
        if (fecha && !okDate(fecha)) return bad('La fecha debe ser AAAA-MM-DD.'); if (hora && !okTime(hora)) return bad('La hora debe ser HH:MM.');
        if (fecha) s.fecha = fecha; if (hora) s.hora = hora; s.estado = 'Pendiente';
        log('Programación', `Reprogramó ${s.id} para ${s.fecha} ${s.hora} (vía Yerleny)`); done(); return good(`${s.id} reprogramada: ${s.fecha} ${s.hora}.`, `Reprogramé ${s.id}`);
      }
      if (accion === 'cancelar') {
        const si = await confirmar(`¿Cancelar y quitar la salida ${s.id} (${s.p}, ${s.fecha} ${s.hora})?`);
        if (!si) return bad('El usuario no confirmó: no se canceló.', `Cancelado: no quité ${s.id}`);
        S.SAL = S.SAL.filter(x => x !== s); log('Programación', `Canceló la salida ${s.id} (vía Yerleny)`); done(); return good(`${s.id} cancelada.`, `Cancelé ${s.id}`);
      }
      return bad('Acción inválida.');
    },

    gestionar_equipo({ id, accion, responsable, proyecto }) {
      const e = findE(id); if (!e) return bad(`No existe el equipo «${id}».`);
      if (accion === 'prestar') {
        if (e.estado !== 'Disponible') return bad(`${e.id} no está disponible (${e.estado}).`);
        if (daysTo(e.cal) < 0) return bad(`${e.id} tiene la calibración vencida: no se puede prestar.`);
        const per = pick(responsable || '', S.PER.map(x => x.n)); if (!per) return bad(`Indica un responsable del personal. Opciones: ${S.PER.map(x => x.n).join('; ')}.`);
        const p = findP(proyecto || ''); if (!p || p.estado === 'Entregado') return bad('Indica un proyecto activo.');
        e.estado = 'En uso'; e.resp = `${per} (${p.id})`; e.hist.unshift(`Prestado a ${per} para ${p.id}`);
        log('Inventario', `Prestó ${e.id} a ${per} (vía Yerleny)`); done(); return good(`${e.id} prestado a ${per} para ${p.id}.`, `Presté ${e.id} a ${per}`);
      }
      if (accion === 'devolver') { if (e.estado === 'Disponible') return bad(`${e.id} ya está en almacén.`); e.estado = 'Disponible'; e.resp = 'Almacén de topografía'; e.hist.unshift('Devuelto a almacén'); log('Inventario', `Recibió ${e.id} en almacén (vía Yerleny)`); done(); return good(`${e.id} devuelto a almacén.`, `Recibí ${e.id} en almacén`) }
      if (accion === 'mantenimiento') { e.estado = 'En mantenimiento'; e.resp = 'Taller externo'; e.hist.unshift('Enviado a mantenimiento'); log('Inventario', `Envió ${e.id} a mantenimiento (vía Yerleny)`); done(); return good(`${e.id} enviado a mantenimiento.`, `Envié ${e.id} a mantenimiento`) }
      return bad('Acción inválida.');
    }
  };

  async function run(name, input) {
    try {
      const f = T[name]; if (!f) return bad(`Herramienta desconocida: ${name}.`);
      if (PERM[name] && !canDo(PERM[name])) return bad(`Tu rol (${CUR.rol}) no permite esta acción.`, `Sin permiso: ${name.replace(/_/g, ' ')}`);
      return await f(input || {});
    } catch (e) { return bad('Error interno: ' + (e && e.message)) }
  }

  /* ---------- conversación ---------- */
  const store = () => 'yerleny.v1:' + (CUR ? CUR.u : '');
  function persist() { try { sessionStorage.setItem(store(), JSON.stringify({ hist, ui: ui.filter(x => x.k !== 'c' || x.st !== 'p') })) } catch (e) { } }
  function load() { try { const j = JSON.parse(sessionStorage.getItem(store()) || 'null'); hist = j?.hist || []; ui = j?.ui || [] } catch (e) { hist = []; ui = [] } }
  function trim() { while (hist.length > 30) { let i = 1; while (i < hist.length && !(hist[i].role === 'user' && typeof hist[i].content === 'string')) i++; if (i >= hist.length) break; hist.splice(0, i) } }

  class YErr extends Error { constructor(code, status) { super(code); this.code = code; this.status = status } }
  async function call() {
    trim();
    let r; try {
      r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', ...(code ? { 'x-yerleny-code': code } : {}) }, body: JSON.stringify({ messages: hist, contexto: { fecha: plus(0), usuario: CUR.n, rol: CUR.rol } }) });
    } catch (e) { throw new YErr('red', 0) }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new YErr(j.error || 'error', r.status);
    return j;
  }
  const MSG = {
    sin_clave: 'Todavía no tengo mi clave de IA. Quien administra el sistema debe agregar la variable **GEMINI_API_KEY** (gratis en Google AI Studio) en Vercel (Settings → Environment Variables) y volver a publicar. Mientras tanto puedes usar el sistema normalmente.',
    clave_invalida: 'La clave de IA configurada en el servidor no es válida. Hay que revisarla en Vercel (GEMINI_API_KEY).',
    limite: 'Hay demasiadas consultas seguidas. Espera unos minutos y vuelve a intentarlo.',
    ia_no_disponible: 'El servicio de IA no respondió. Inténtalo de nuevo en un momento.',
    red: 'No pude conectarme con el servidor. Revisa tu conexión e inténtalo otra vez.',
    cuerpo: 'La conversación se volvió demasiado larga. Pulsa 🗑 para empezar una nueva.',
    origen: 'Esta página no está autorizada para hablar conmigo.'
  };

  async function send(text) {
    text = String(text || '').trim(); if (busy || !text || !CUR) return;
    busy = true; const base = hist.length;
    hist.push({ role: 'user', content: text }); ui.push({ k: 'u', t: text }); paint(true);
    try {
      for (let i = 0; i < MAXLOOP; i++) {
        const r = await call();
        hist.push({ role: 'assistant', content: r.content });
        const t = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim(); if (t) ui.push({ k: 'b', t });
        const uses = r.content.filter(b => b.type === 'tool_use');
        if (!uses.length) break;
        const out = [];
        for (const u of uses) { const o = await run(u.name, u.input); out.push({ type: 'tool_result', tool_use_id: u.id, content: String(o.text).slice(0, 14000), ...(o.ok ? {} : { is_error: true }) }); if (o.act) ui.push({ k: 'a', t: o.act, ok: o.ok }); paint(true) }
        hist.push({ role: 'user', content: out });
        if (i === MAXLOOP - 1) ui.push({ k: 'b', t: 'Hice varias acciones seguidas. Dime si quieres que continúe.' });
      }
    } catch (e) {
      hist.length = base;
      if (e.code === 'codigo') { ui.push({ k: 'code', t: 'Este asistente pide un código de acceso. Escríbelo para continuar:' }); pendingText = text }
      else ui.push({ k: 'e', t: MSG[e.code] || 'No pude completar la solicitud (' + (e.code || 'error') + ').' });
    }
    busy = false; persist(); paint(true);
  }
  let pendingText = '';

  /* ---------- interfaz ---------- */
  const md = s => {
    const lines = esc(s).split('\n'); let h = '', ul = false;
    const inl = x => x.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    for (const l of lines) { const m = l.match(/^\s*[-*•]\s+(.*)/); if (m) { if (!ul) { h += '<ul>'; ul = true } h += '<li>' + inl(m[1]) + '</li>' } else { if (ul) { h += '</ul>'; ul = false } if (l.trim()) h += '<p>' + inl(l) + '</p>' } }
    return h + (ul ? '</ul>' : '');
  };
  const SUG = () => canDo('p-new') ? ['¿Qué proyectos están en campo?', 'Crea una solicitud para Constructora Oriental, replanteo de obra civil, urgencia alta', 'Programa una salida de Brigada Este para LEV-2026-002 mañana a las 7', 'Dame un resumen de las alertas'] : ['¿Qué proyectos están en campo?', '¿Qué salidas hay esta semana?', '¿Qué equipos tienen la calibración vencida?', 'Dame un resumen de las alertas'];
  function paint(scroll) {
    const box = $y('#ymsgs'); if (!box) return;
    let h = '';
    if (!ui.length) h += `<div class="ym b"><p>¡Hola${CUR ? ', ' + esc(CUR.n.split(' ')[0].replace(/^(Top\.|Arq\.)$/, '')) : ''}! Soy <b>Yerleny</b>, la asistente de ToPo-CaSa. Escríbeme lo que necesites y lo hago: consultar datos, crear solicitudes, programar salidas, mover estados o gestionar equipos.</p></div><div class="ysug">${SUG().map(s => `<button type="button" data-ys="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
    for (const m of ui) {
      if (m.k === 'u') h += `<div class="ym u">${esc(m.t).replace(/\n/g, '<br>')}</div>`;
      else if (m.k === 'b') h += `<div class="ym b">${md(m.t)}</div>`;
      else if (m.k === 'e') h += `<div class="ym e">${md(m.t)}</div>`;
      else if (m.k === 'a') h += `<div class="yact ${m.ok ? '' : 'no'}">${m.ok ? '✓' : '•'} ${esc(m.t)}</div>`;
      else if (m.k === 'c') h += `<div class="yconf"><b>Confirma</b><div>${esc(m.t)}</div>${m.st === 'p' ? `<div class="r"><button type="button" class="go" data-yc="${m.id}:1">Sí, confirmar</button><button type="button" data-yc="${m.id}:0">No</button></div>` : `<div class="sm muted" style="margin-top:6px">${m.st === 'y' ? 'Confirmado' : 'Cancelado'}</div>`}</div>`;
      else if (m.k === 'code') h += `<div class="ym b"><p>${esc(m.t)}</p><div class="ycode"><input id="ycodein" type="password" autocomplete="off" aria-label="Código de acceso"><button type="button" data-ycode>Entrar</button></div></div>`;
    }
    if (busy) h += '<div class="ydots" aria-label="Yerleny está escribiendo"><i></i><i></i><i></i></div>';
    box.innerHTML = h; if (scroll) box.scrollTop = box.scrollHeight;
    const b = $y('#ysend'); if (b) b.disabled = busy;
  }

  function build() {
    if ($y('#yfab')) return;
    const fab = document.createElement('button'); fab.id = 'yfab'; fab.type = 'button'; fab.className = 'yfab'; fab.hidden = true;
    fab.setAttribute('aria-haspopup', 'dialog'); fab.setAttribute('aria-expanded', 'false'); fab.innerHTML = '<span class="yav" aria-hidden="true">Y</span><span>Yerleny</span>';
    const p = document.createElement('section'); p.id = 'ypanel'; p.className = 'ypanel'; p.hidden = true; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Chat con Yerleny');
    p.innerHTML = `<div class="yh"><span class="yav" aria-hidden="true">Y</span><div class="sp"><b>Yerleny</b><span class="s">Asistente con IA de ToPo-CaSa</span></div><button type="button" id="yclear" title="Nueva conversación" aria-label="Nueva conversación">🗑</button><button type="button" id="yclose" title="Cerrar" aria-label="Cerrar chat">✕</button></div><div class="ymsgs" id="ymsgs" aria-live="polite"></div><form class="yf" id="yform"><textarea id="yin" rows="1" placeholder="Escríbele a Yerleny…" aria-label="Mensaje para Yerleny" maxlength="2000"></textarea><button id="ysend" type="submit">Enviar</button></form>`;
    document.body.append(fab, p);
    fab.onclick = () => toggle(true); $y('#yclose').onclick = () => toggle(false);
    $y('#yclear').onclick = () => { if (busy) return; hist = []; ui = []; pend.forEach(r => r(false)); pend.clear(); persist(); paint(true) };
    $y('#yform').onsubmit = e => { e.preventDefault(); const t = $y('#yin'); const v = t.value; t.value = ''; t.style.height = 'auto'; send(v) };
    const t = $y('#yin');
    t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $y('#yform').requestSubmit() } });
    t.addEventListener('input', () => { t.style.height = 'auto'; t.style.height = Math.min(110, t.scrollHeight) + 'px' });
    p.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); toggle(false) } });
    $y('#ymsgs').addEventListener('click', e => {
      const s = e.target.closest('[data-ys]'); if (s) return send(s.dataset.ys);
      const c = e.target.closest('[data-yc]'); if (c) { const [id, v] = c.dataset.yc.split(':'); const m = ui.find(x => x.id === id); if (m && m.st === 'p') { m.st = v === '1' ? 'y' : 'n'; const r = pend.get(id); pend.delete(id); r && r(v === '1'); paint() } return }
      if (e.target.closest('[data-ycode]')) { const v = $y('#ycodein').value.trim(); if (!v) return; code = v; ui = ui.filter(x => x.k !== 'code'); const t = pendingText; pendingText = ''; ui = ui.filter((x, i, a) => !(x.k === 'u' && x.t === t && i === a.length - 1)); send(t) }
    });
  }
  function toggle(v) {
    isOpen = v; $y('#ypanel').hidden = !v; $y('#yfab').hidden = v || !CUR; $y('#yfab').setAttribute('aria-expanded', String(v));
    if (v) { paint(true); setTimeout(() => $y('#yin').focus(), 30) } else $y('#yfab').focus();
  }
  function sync() {
    build();
    const u = CUR ? CUR.u : null;
    if (u !== user) { user = u; pend.forEach(r => r(false)); pend.clear(); if (u) load(); else { hist = []; ui = []; code = '' } if (isOpen && !u) isOpen = false; if (u) paint() }
    $y('#yfab').hidden = !CUR || isOpen; $y('#ypanel').hidden = !CUR || !isOpen;
  }

  const baseRender = window.render;
  window.render = function () { const r = baseRender.apply(this, arguments); try { sync() } catch (e) { } return r };
  window.Yerleny = { run, send, sync, _state: () => ({ hist, ui }) };
  if (CUR) sync();
})();
