/* Yerleny · asistente de IA de ToPo-CaSa (cliente).
   Conversa con /api/yerleny (la clave de IA vive en el servidor) y ejecuta sus herramientas
   sobre los datos de este navegador, respetando el rol de quien inició sesión. */
(function () {
  'use strict';
  const API = '/api/yerleny', MAXLOOP = 8;
  let hist = [], ui = [], busy = false, isOpen = false, user = null, code = '';
  const pend = new Map(), files = new Map(); let att = [];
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

  const PERM = { crear_proyecto: 'p-new', editar_proyecto: 'p-edit', cambiar_estado_proyecto: 'p-next', eliminar_proyecto: 'p-del', programar_salida: 's-new', gestionar_salida: 's-conf', gestionar_equipo: 'e-lend',
    gestionar_personal: i => 'per-' + ({ crear: 'new', editar: 'edit', eliminar: 'del' })[i.accion],
    gestionar_plano: i => (i.accion === 'aprobar' ? 'pl-apr' : i.accion === 'rechazar' ? 'pl-rej' : 'pl-new'),
    gestionar_libreta: () => 'c-pt', gestionar_documento: () => 'd-new', actualizar_costos: () => 'k-edit', gestionar_catalogo: () => 'cat-add' };
  PERM.guardar_adjunto = () => null; PERM.generar_informe = () => null;
  const CATS = ['Estaciones totales', 'GPS/GNSS', 'Drones', 'Niveles', 'Prismas y accesorios'], FACT = ['Sin presupuesto', 'Presupuesto aprobado', 'En ejecución', 'Facturado 50% (anticipo)', 'Listo para facturar', 'Pagado / cerrado'];
  const findPer = n => { const k = norm(n); return S.PER.find(x => norm(x.n) === k) || S.PER.find(x => norm(x.n).includes(k) && k.length > 2) };
  const findPl = id => { const k = norm(id).replace(/\s/g, ''); return S.PL.find(x => norm(x.id) === k) };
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

    async gestionar_equipo({ id, accion, responsable, proyecto, nombre, categoria, serie, calibracion }) {
      if (accion === 'crear') {
        if (!canDo('e-new')) return bad(`Tu rol (${CUR.rol}) no permite esta acción.`);
        if (!nombre) return bad('Falta el nombre del instrumento.'); const cod = String(id || '').trim(); if (!cod) return bad('Falta el código.'); if (findE(cod)) return bad(`Ya existe ${cod}.`);
        const cat = categoria ? pick(categoria, CATS) : CATS[0]; if (!cat) return bad(`Categoría inválida. Opciones: ${CATS.join(', ')}.`);
        const cal = calibracion || plus(180); if (!okDate(cal)) return bad('La fecha debe ser AAAA-MM-DD.');
        S.EQ.push({ id: cod, serie: serie || '', nom: nombre, cat, cal, estado: 'Disponible', resp: 'Almacén de topografía', hist: ['Alta en inventario'] });
        log('Inventario', `Registró el equipo ${cod} (vía Yerleny)`); done(); return good(`Equipo ${cod} registrado.`, `Registré ${cod}`);
      }
      const e = findE(id); if (!e) return bad(`No existe el equipo «${id}».`);
      if (accion === 'editar') {
        if (!canDo('e-edit')) return bad(`Tu rol (${CUR.rol}) no permite esta acción.`);
        if (nombre) e.nom = nombre; if (serie != null && serie !== '') e.serie = serie; if (categoria) { const c = pick(categoria, CATS); if (!c) return bad(`Categoría inválida. Opciones: ${CATS.join(', ')}.`); e.cat = c }
        if (calibracion) { if (!okDate(calibracion)) return bad('La fecha debe ser AAAA-MM-DD.'); e.cal = calibracion }
        log('Inventario', `Editó el equipo ${e.id} (vía Yerleny)`); done(); return good(`${e.id} actualizado.`, `Edité ${e.id}`);
      }
      if (accion === 'calibrar') {
        if (!canDo('e-cal')) return bad(`Tu rol (${CUR.rol}) no permite esta acción.`);
        const cal = calibracion || plus(365); if (!okDate(cal)) return bad('La fecha debe ser AAAA-MM-DD.');
        e.cal = cal; e.hist.unshift(`Calibrado el ${plus(0)}; vence ${cal}`); log('Inventario', `Registró la calibración de ${e.id} (vía Yerleny)`); done(); return good(`${e.id} calibrado; vence ${cal}.`, `Calibré ${e.id}`);
      }
      if (accion === 'eliminar') {
        if (!canDo('e-del')) return bad(`Tu rol (${CUR.rol}) no permite esta acción.`);
        if (!await confirmar(`¿Eliminar el equipo ${e.id} (${e.nom}) del inventario?`)) return bad('El usuario no confirmó: no se eliminó.', `Cancelado: no eliminé ${e.id}`);
        S.EQ = S.EQ.filter(x => x !== e); if (S.sel.e === e.id) S.sel.e = null; log('Inventario', `Eliminó el equipo ${e.id} (vía Yerleny)`); done(); return good(`${e.id} eliminado.`, `Eliminé ${e.id}`);
      }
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
    },

    async gestionar_personal(a) {
      const { accion } = a; let p = findPer(a.nombre || '');
      const apply = (o) => {
        if (a.cargo) o.rol = a.cargo; if (a.brigada) { const b = pick(a.brigada, [...S.cat.brig, 'Gabinete']); if (!b) return `Brigada inválida. Opciones: ${[...S.cat.brig, 'Gabinete'].join(', ')}.`; o.brig = b }
        if (a.estado) { const e = pick(a.estado, ['Disponible', 'En campo', 'En gabinete', 'Vacaciones']); if (!e) return 'Estado inválido (Disponible, En campo, En gabinete, Vacaciones).'; o.est = e }
        if (a.horas != null) o.h = Math.min(80, Math.max(0, +a.horas || 0)); if (a.cumplimiento != null) o.cum = Math.min(100, Math.max(0, +a.cumplimiento || 0));
        if (a.certificaciones != null) o.cert = String(a.certificaciones).split(',').map(x => x.trim()).filter(Boolean);
      };
      if (accion === 'crear') {
        const n = String(a.nombre || '').trim(); if (!n) return bad('Falta el nombre.'); if (S.PER.some(x => norm(x.n) === norm(n))) return bad(`Ya existe ${n}.`);
        if (!a.cargo) return bad('Falta el cargo.');
        const o = { n, rol: '', brig: 'Gabinete', est: 'Disponible', h: 0, cum: 90, cert: [] }; const er = apply(o); if (er) return bad(er);
        S.PER.push(o); log('Administración', `Agregó a ${n} al personal (vía Yerleny)`); done(); return good(`${n} agregado al personal.`, `Agregué a ${n}`);
      }
      if (!p) return bad(`No encuentro a «${a.nombre}» en el personal.`);
      if (accion === 'editar') {
        if (a.nuevo_nombre) { const n = String(a.nuevo_nombre).trim(); if (S.PER.some(x => x !== p && norm(x.n) === norm(n))) return bad(`Ya existe ${n}.`); p.n = n }
        const er = apply(p); if (er) return bad(er); log('Administración', `Editó a ${p.n} (vía Yerleny)`); done(); return good(`${p.n} actualizado.`, `Edité a ${p.n}`);
      }
      if (accion === 'eliminar') {
        if (!await confirmar(`¿Quitar a ${p.n} del personal?`)) return bad('El usuario no confirmó: no se quitó.', `Cancelado: no quité a ${p.n}`);
        S.PER = S.PER.filter(x => x !== p); log('Administración', `Quitó a ${p.n} del personal (vía Yerleny)`); done(); return good(`${p.n} quitado del personal.`, `Quité a ${p.n}`);
      }
      return bad('Acción inválida.');
    },

    async gestionar_plano(a) {
      const { accion } = a;
      if (accion === 'crear') {
        if (!a.titulo) return bad('Falta el título del plano.'); const p = findP(a.proyecto || ''); if (!p) return bad('Indica un proyecto existente.');
        const ela = a.elaboro ? (findPer(a.elaboro)?.n || a.elaboro) : (S.PER.find(x => x.brig === 'Gabinete')?.n || 'Por asignar');
        const id = 'PL-' + String(S.PL.length + 1).padStart(3, '0');
        S.PL.push({ id, tit: a.titulo, p: p.id, ela, sup: a.superficie || '0.00 m²', per: a.perimetro || '0.00 m', v: '1.0', rev: a.reviso ? (findPer(a.reviso)?.n || a.reviso) : 'Por asignar', apr: '', estado: 'En proceso' });
        S.sel.pl = id; log('Gabinete y planos', `Subió el plano ${id} (vía Yerleny)`); done(); return good(`Plano ${id} creado para ${p.id}.`, `Creé el plano ${id}`);
      }
      const p = findPl(a.id || ''); if (!p) return bad(`No existe el plano «${a.id}».`);
      if (accion === 'editar') {
        if (a.titulo) p.tit = a.titulo; if (a.superficie) p.sup = a.superficie; if (a.perimetro) p.per = a.perimetro; if (a.elaboro) p.ela = findPer(a.elaboro)?.n || a.elaboro; if (a.reviso) p.rev = findPer(a.reviso)?.n || a.reviso;
        log('Gabinete y planos', `Editó ${p.id} (vía Yerleny)`); done(); return good(`${p.id} actualizado.`, `Edité ${p.id}`);
      }
      if (accion === 'nueva_version') { const [x, y] = p.v.split('.').map(Number); p.v = x + '.' + (y + 1); p.estado = 'En proceso'; p.apr = ''; log('Gabinete y planos', `Subió la versión ${p.v} de ${p.id} (vía Yerleny)`); done(); return good(`${p.id} ahora en v${p.v}.`, `${p.id} v${p.v}`) }
      if (accion === 'enviar_revision') { p.estado = 'En revisión'; log('Gabinete y planos', `Envió ${p.id} a revisión (vía Yerleny)`); done(); return good(`${p.id} enviado a revisión.`, `${p.id} → revisión`) }
      if (accion === 'aprobar') { if (p.estado !== 'En revisión') return bad('Primero hay que enviar el plano a revisión.'); p.estado = 'Aprobado'; p.apr = CUR.n || CUR.u; log('Gabinete y planos', `Aprobó ${p.id} (vía Yerleny)`); done(); return good(`${p.id} aprobado.`, `Aprobé ${p.id}`) }
      if (accion === 'rechazar') { if (!a.motivo) return bad('Falta el motivo del rechazo.'); p.estado = 'En proceso'; p.apr = ''; log('Gabinete y planos', `Rechazó ${p.id}: ${a.motivo} (vía Yerleny)`); done(); return good(`${p.id} rechazado y devuelto a proceso.`, `Rechacé ${p.id}`) }
      if (accion === 'eliminar') {
        if (!await confirmar(`¿Eliminar el plano ${p.id} (${p.tit})?`)) return bad('El usuario no confirmó: no se eliminó.', `Cancelado: no eliminé ${p.id}`);
        S.PL = S.PL.filter(x => x !== p); S.sel.pl = null; log('Gabinete y planos', `Eliminó el plano ${p.id} (vía Yerleny)`); done(); return good(`${p.id} eliminado.`, `Eliminé ${p.id}`);
      }
      return bad('Acción inválida.');
    },

    async gestionar_libreta(a) {
      const l = S.LIB[+a.indice]; if (!l) return bad('No existe esa libreta. Consulta las libretas para ver los índices.');
      const { accion } = a;
      if (accion === 'agregar_punto') {
        if (!a.punto) return bad('Falta el nombre del punto.'); if ([a.norte, a.este, a.cota].some(x => x == null || !isFinite(+x))) return bad('Faltan norte, este y cota (números).');
        if (l.pts.some(p => p[0] === a.punto)) return bad('Ya existe un punto con ese nombre.');
        l.pts.push([a.punto, +a.norte, +a.este, +a.cota, a.descripcion || '']); l.ok = false; log('Datos de campo', `Agregó el punto ${a.punto} a ${l.arch} (vía Yerleny)`); done(); return good(`Punto ${a.punto} agregado a ${l.arch}.`, `Agregué el punto ${a.punto}`);
      }
      if (accion === 'agregar_nota') { if (!a.texto) return bad('Falta el texto.'); l.notas = (l.notas ? l.notas + '\n' : '') + a.texto; log('Datos de campo', `Agregó una nota a ${l.arch} (vía Yerleny)`); done(); return good('Nota agregada.', 'Agregué una nota') }
      if (accion === 'agregar_foto') { if (!a.texto) return bad('Falta la descripción.'); l.fotos.push(a.texto); log('Datos de campo', `Agregó una foto a ${l.arch} (vía Yerleny)`); done(); return good('Foto agregada.', 'Agregué una foto') }
      if (accion === 'validar') {
        const ids = new Set(); let malos = 0; l.pts.forEach(p => { if (ids.has(p[0]) || [1, 2, 3].some(i => !isFinite(+p[i]))) malos++; ids.add(p[0]) });
        l.ok = !malos; log('Datos de campo', `Validó ${l.arch} (vía Yerleny)`); done(); return malos ? bad(`${malos} punto(s) con problemas (duplicados o coordenadas inválidas).`) : good(`${l.arch} validada sin errores.`, `Validé ${l.arch}`);
      }
      if (accion === 'eliminar') {
        if (!await confirmar(`¿Eliminar la libreta ${l.arch}?`)) return bad('El usuario no confirmó: no se eliminó.', `Cancelado: no eliminé ${l.arch}`);
        S.LIB.splice(+a.indice, 1); S.lib = 0; log('Datos de campo', `Eliminó la libreta ${l.arch} (vía Yerleny)`); done(); return good('Libreta eliminada.', `Eliminé ${l.arch}`);
      }
      return bad('Acción inválida.');
    },

    async gestionar_documento(a) {
      if (a.accion === 'registrar') {
        if (!a.nombre) return bad('Falta el nombre del documento.'); const p = findP(a.proyecto || ''); if (!p) return bad('Indica un proyecto existente.');
        const id = 'DOC-' + String(100 + S.DOC.length + Math.floor(Math.random() * 900));
        S.DOC.unshift({ id, nom: a.nombre, tipo: a.tipo || 'Otro', p: p.id, acc: a.acceso || 'Técnico / Jefatura', fecha: plus(0), peso: '—' });
        log('Archivo técnico', `Registró «${a.nombre}» (vía Yerleny)`); done(); return good(`Documento ${id} registrado (sin archivo adjunto).`, `Registré «${a.nombre}»`);
      }
      if (a.accion === 'eliminar') {
        const n = norm(a.id || ''); const d = S.DOC.find(x => norm(x.id) === n) || S.DOC.find(x => norm(x.nom) === n); if (!d) return bad(`No existe el documento «${a.id}».`);
        if (!await confirmar(`¿Eliminar «${d.nom}» del archivo técnico?`)) return bad('El usuario no confirmó: no se eliminó.', `Cancelado: no eliminé «${d.nom}»`);
        S.DOC = S.DOC.filter(x => x !== d); if (d.blob) try { FILES.del(d.id) } catch (e) { } log('Archivo técnico', `Eliminó «${d.nom}» (vía Yerleny)`); done(); return good('Documento eliminado.', `Eliminé «${d.nom}»`);
      }
      return bad('Acción inválida.');
    },

    generar_informe({ proyecto }) {
      const p = findP(proyecto || ''); if (!p) return bad(`No existe el proyecto «${proyecto}».`);
      if (typeof imprimirInforme !== 'function') return bad('Los informes no están disponibles.');
      imprimirInforme(p); return good(`Informe de ${p.id} listo: en la ventana de impresión elige «Guardar como PDF».`, `Generé el informe de ${p.id}`);
    },

    async guardar_adjunto(a) {
      const f = files.get(a.archivo) || [...files.values()].find(x => norm(x.name) === norm(a.archivo || '')) || (files.size === 1 && !a.archivo ? [...files.values()][0] : null);
      if (!f) return bad('No encuentro ese archivo adjunto. El usuario debe adjuntarlo con el clip 📎 del chat.');
      const p = findP(a.proyecto || ''); if (!p) return bad('Indica el proyecto al que pertenece el archivo.');
      if (a.como === 'libreta') {
        if (!canDo('c-imp')) return bad(`Tu rol (${CUR.rol}) no permite importar datos de campo.`);
        const tx = await f.text();
        const pts = tx.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => { const sep = l.includes(';') ? ';' : l.includes('\t') ? '\t' : l.includes(',') ? ',' : /\s+/; const dc = sep !== ','; return l.trim().split(sep).map(c => { c = c.trim(); return dc && /^-?\d+,\d+$/.test(c) ? c.replace(',', '.') : c }) }).filter(c => c.length >= 4 && isFinite(+c[1]) && isFinite(+c[2]) && isFinite(+c[3])).map(c => [c[0], +c[1], +c[2], +c[3], c[4] || '']);
        if (!pts.length) return bad('No encontré puntos. Formato esperado: punto, norte, este, cota, descripción.');
        S.LIB.push({ p: p.id, arch: f.name, fecha: plus(0), ok: false, notas: 'Archivo importado. Pendiente de validar.', fotos: [], pts }); S.lib = S.LIB.length - 1;
        log('Datos de campo', `Importó ${f.name} (${pts.length} puntos, vía Yerleny)`); files.delete(f.name); done(); return good(`Libreta importada con ${pts.length} puntos (índice ${S.LIB.length - 1}).`, `Importé ${f.name}`);
      }
      if (!canDo('d-new')) return bad(`Tu rol (${CUR.rol}) no permite archivar documentos.`);
      const d = await saveDoc({ f, nom: a.nombre || f.name, tipo: a.tipo || 'Otro', p: p.id, acc: a.acceso || 'Técnico / Jefatura' });
      files.delete(f.name); done(); return good(`Documento ${d.id} archivado en ${p.id}: ${d.nom} (${d.peso}).`, `Archivé «${d.nom}»`);
    },

    actualizar_costos(a) {
      const p = findP(a.id || ''); if (!p) return bad(`No existe el proyecto «${a.id}».`);
      const keys = ['personal', 'combustible', 'equipos', 'viaticos']; let hubo = false;
      keys.forEach((k, i) => { if (a[k] != null) { p.c[i] = Math.max(0, +a[k] || 0); hubo = true } });
      if (a.facturacion) { const f = pick(a.facturacion, FACT); if (!f) return bad(`Facturación inválida. Opciones: ${FACT.join('; ')}.`); p.fact = f; hubo = true }
      if (!hubo) return bad('No indicaste qué actualizar.');
      log('Costos', `Actualizó costos de ${p.id} (vía Yerleny)`); done(); return good(`Costos de ${p.id} actualizados.`, `Costos de ${p.id}`);
    },

    async gestionar_catalogo({ lista, accion, nombre }) {
      const l = S.cat[lista]; if (!l) return bad('Catálogo inválido.'); const n = String(nombre || '').trim(); if (!n) return bad('Falta el nombre.');
      if (accion === 'agregar') { if (l.some(x => norm(x) === norm(n))) return bad('Ya existe.'); l.push(n); log('Administración', `Agregó «${n}» al catálogo (vía Yerleny)`); done(); return good(`«${n}» agregado.`, `Agregué «${n}»`) }
      if (accion === 'quitar') {
        const x = pick(n, l); if (!x) return bad('No existe ese elemento.'); if (l.length <= 1) return bad('Debe quedar al menos un elemento.');
        if (!await confirmar(`¿Quitar «${x}» del catálogo?`)) return bad('El usuario no confirmó.', 'Cancelado');
        l.splice(l.indexOf(x), 1); log('Administración', `Quitó «${x}» del catálogo (vía Yerleny)`); done(); return good(`«${x}» quitado.`, `Quité «${x}»`);
      }
      return bad('Acción inválida.');
    }
  };

  async function run(name, input) {
    try {
      const f = T[name]; if (!f) return bad(`Herramienta desconocida: ${name}.`);
      const pm = typeof PERM[name] === 'function' ? PERM[name](input || {}) : PERM[name];
      if (pm && !canDo(pm)) return bad(`Tu rol (${CUR.rol}) no permite esta acción.`, `Sin permiso: ${name.replace(/_/g, ' ')}`);
      return await f(input || {});
    } catch (e) { return bad('Error interno: ' + (e && e.message)) }
  }

  /* ---------- conversación ---------- */
  const store = () => 'yerleny.v1:' + (CUR ? CUR.u : '');
  function persist() { try { sessionStorage.setItem(store(), JSON.stringify({ hist: hist.map(m => Array.isArray(m.content) && m.content.some(b => b.type === 'file') ? { ...m, content: m.content.map(b => b.type === 'file' ? { type: 'text', text: `[archivo «${b.name}» leído antes]` } : b) } : m), ui: ui.filter(x => x.k !== 'c' || x.st !== 'p') })) } catch (e) { } }
  function load() { try { const j = JSON.parse(sessionStorage.getItem(store()) || 'null'); hist = j?.hist || []; ui = j?.ui || [] } catch (e) { hist = []; ui = [] } }
  function trim() { while (hist.length > 30) { let i = 1; while (i < hist.length && !(hist[i].role === 'user' && (typeof hist[i].content === 'string' || (Array.isArray(hist[i].content) && !hist[i].content.some(b => b.type === 'tool_result'))))) i++; if (i >= hist.length) break; hist.splice(0, i) } }

  class YErr extends Error { constructor(code, status) { super(code); this.code = code; this.status = status } }
  async function call(onDelta) {
    trim();
    let r; try {
      r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', ...(code ? { 'x-yerleny-code': code } : {}) }, body: JSON.stringify({ stream: true, messages: hist, contexto: { fecha: plus(0), usuario: CUR.n, rol: CUR.rol } }) });
    } catch (e) { throw new YErr('red', 0) }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new YErr(j.error || 'error', r.status) }
    if (!(r.headers.get('content-type') || '').includes('text/event-stream')) return await r.json();
    const dec = new TextDecoder(); let buf = '', fin = null;
    const proc = bloque => { const l = bloque.split(/\r?\n/).find(x => x.startsWith('data:')); if (!l) return; let o; try { o = JSON.parse(l.slice(5)) } catch { return } if (o.t && onDelta) onDelta(o.t); if (o.done) fin = o.done; if (o.error) throw new YErr(o.error, 502) };
    try {
      const rd = r.body.getReader();
      for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.search(/\r?\n\r?\n/)) >= 0) { proc(buf.slice(0, i)); buf = buf.slice(i).replace(/^\r?\n\r?\n/, '') } }
      if (buf.trim()) proc(buf);
    } catch (e) { if (e instanceof YErr) throw e; throw new YErr('red', 0) }
    if (!fin) throw new YErr('ia_no_disponible', 502);
    return fin;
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

  function paintAtt() {
    const el = $y('#yatt'); if (!el) return; el.hidden = !att.length;
    el.innerHTML = att.map((f, i) => `<span class="yachip">📎 ${escY(f.name)} <small>${fmtSize(f.size)}</small><button type="button" data-yx="${i}" aria-label="Quitar ${escY(f.name)}">×</button></span>`).join('');
  }
  const escY = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const TEXTO = /\.(txt|csv|md|json|kml|geojson|xml|log|tsv|gpx)$/i, MAXF = 2 * 1048576;
  const b64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f) });
  async function leerAdjuntos(lista) {
    const notas = [], bloques = [];
    for (const f of lista) {
      const d = `«${f.name}» (${fmtSize(f.size)}${f.type ? ', ' + f.type : ''})`;
      try {
        if (f.type.startsWith('text/') || TEXTO.test(f.name)) { const t = (await f.text()).slice(0, 40000); notas.push(`${d}. Contenido:\n\`\`\`\n${t}\n\`\`\``) }
        else if (['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.type) && f.size <= MAXF) { bloques.push({ type: 'file', mime: f.type, name: f.name, data: await b64(f) }); notas.push(`${d}. Va adjunto para que lo leas.`) }
        else notas.push(`${d}. No puedo leer este formato (o pesa más de 2 MB), pero se puede archivar con guardar_adjunto.`);
      } catch (e) { notas.push(`${d}. No pude leerlo.`) }
    }
    return { notas, bloques };
  }
  const quitarArchivosViejos = () => hist.forEach(m => { if (Array.isArray(m.content) && m.content.some(b => b.type === 'file')) m.content = m.content.map(b => b.type === 'file' ? { type: 'text', text: `[archivo «${b.name}» leído antes]` } : b) });
  async function send(text) {
    text = String(text || '').trim(); if (busy || (!text && !att.length) || !CUR) return;
    let bloques = [];
    if (att.length) {
      busy = true; paint(true);
      att.forEach(f => files.set(f.name, f)); const lec = await leerAdjuntos(att); bloques = lec.bloques; att = []; paintAtt();
      text = (text || 'Te adjunto estos archivos.') + `\n[Archivos adjuntos: ${lec.notas.join(' | ')}]`;
    }
    busy = true; const base = hist.length;
    if (bloques.length) quitarArchivosViejos();
    hist.push({ role: 'user', content: bloques.length ? [{ type: 'text', text }, ...bloques] : text }); ui.push({ k: 'u', t: text.replace(/```[\s\S]*?```/g, '```…```') }); paint(true);
    try {
      for (let i = 0; i < MAXLOOP; i++) {
        let vivo = null;
        const r = await call(d => { if (!vivo) { vivo = { k: 'b', t: '', vivo: 1 }; ui.push(vivo) } vivo.t += d; paint(true) });
        hist.push({ role: 'assistant', content: r.content });
        const t = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        if (vivo) { if (t) vivo.t = t; else ui.splice(ui.indexOf(vivo), 1); delete vivo.vivo } else if (t) ui.push({ k: 'b', t });
        const uses = r.content.filter(b => b.type === 'tool_use');
        if (!uses.length) break;
        const out = [];
        for (const u of uses) { const o = await run(u.name, u.input); out.push({ type: 'tool_result', tool_use_id: u.id, content: String(o.text).slice(0, 14000), ...(o.ok ? {} : { is_error: true }) }); if (o.act) ui.push({ k: 'a', t: o.act, ok: o.ok }); paint(true) }
        hist.push({ role: 'user', content: out });
        if (i === MAXLOOP - 1) ui.push({ k: 'b', t: 'Hice varias acciones seguidas. Dime si quieres que continúe.' });
      }
    } catch (e) {
      hist.length = base; ui = ui.filter(x => !x.vivo);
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
    if (busy && !ui.some(x => x.vivo)) h += '<div class="ydots" aria-label="Yerleny está escribiendo"><i></i><i></i><i></i></div>';
    box.innerHTML = h; if (scroll) box.scrollTop = box.scrollHeight;
    const b = $y('#ysend'); if (b) b.disabled = busy;
  }

  function build() {
    if ($y('#yfab')) return;
    const fab = document.createElement('button'); fab.id = 'yfab'; fab.type = 'button'; fab.className = 'yfab'; fab.hidden = true;
    fab.setAttribute('aria-haspopup', 'dialog'); fab.setAttribute('aria-expanded', 'false'); fab.innerHTML = '<span class="yav" aria-hidden="true">Y</span><span>Yerleny</span>';
    const p = document.createElement('section'); p.id = 'ypanel'; p.className = 'ypanel'; p.hidden = true; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Chat con Yerleny');
    p.innerHTML = `<div class="yh"><span class="yav" aria-hidden="true">Y</span><div class="sp"><b>Yerleny</b><span class="s">Asistente con IA de ToPo-CaSa</span></div><button type="button" id="yclear" title="Nueva conversación" aria-label="Nueva conversación">🗑</button><button type="button" id="yclose" title="Cerrar" aria-label="Cerrar chat">✕</button></div><div class="ymsgs" id="ymsgs" aria-live="polite"></div><div class="yatt" id="yatt" hidden></div><form class="yf" id="yform"><button type="button" id="yclip" class="yclip" title="Adjuntar archivo" aria-label="Adjuntar archivo">📎</button><input type="file" id="yfile" multiple hidden><textarea id="yin" rows="1" placeholder="Escríbele a Yerleny…" aria-label="Mensaje para Yerleny" maxlength="2000"></textarea><button id="ysend" type="submit">Enviar</button></form>`;
    document.body.append(fab, p);
    fab.onclick = () => toggle(true); $y('#yclose').onclick = () => toggle(false);
    $y('#yclear').onclick = () => { if (busy) return; hist = []; ui = []; files.clear(); att = []; paintAtt(); pend.forEach(r => r(false)); pend.clear(); persist(); paint(true) };
    $y('#yform').onsubmit = e => { e.preventDefault(); const t = $y('#yin'); const v = t.value; t.value = ''; t.style.height = 'auto'; send(v) };
    $y('#yclip').onclick = () => $y('#yfile').click();
    $y('#yfile').onchange = e => { for (const f of e.target.files) { if (att.length < 5 && f.size <= 50 * 1048576) att.push(f); else toast(f.size > 50 * 1048576 ? `${f.name} supera 50 MB` : 'Máximo 5 archivos por mensaje') } e.target.value = ''; paintAtt() };
    $y('#yatt').onclick = e => { const b = e.target.closest('[data-yx]'); if (b) { att.splice(+b.dataset.yx, 1); paintAtt() } };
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
    isOpen = v; $y('#yfab').classList.remove('ping'); $y('#ypanel').hidden = !v; $y('#yfab').hidden = v || !CUR; $y('#yfab').setAttribute('aria-expanded', String(v));
    if (v) { paint(true); setTimeout(() => $y('#yin').focus(), 30) } else $y('#yfab').focus();
  }
  /* Cada día, la primera vez que alguien entra, Yerleny le deja su resumen sin que lo pida. */
  function resumenMatutino() {
    if (!CUR || typeof resumenDia !== 'function') return;
    const k = 'yerleny.resumen.' + CUR.u + '.' + plus(0); try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1') } catch (e) { return }
    const r = resumenDia(); if (!r.n) return;
    const h = new Date().getHours(), s = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches', n = CUR.n.split(' ')[0].replace(/^(Top\.|Arq\.)$/, '');
    ui.push({ k: 'b', t: `**${s}${n ? ', ' + n : ''}.** Esto es lo que veo hoy:\n` + r.lineas.map(x => '- ' + x).join('\n') + '\n¿Quieres que me encargue de algo?' });
    persist(); const f = $y('#yfab'); if (f && !isOpen) f.classList.add('ping'); paint(true);
  }
  function sync() {
    build();
    const u = CUR ? CUR.u : null;
    if (u !== user) { user = u; pend.forEach(r => r(false)); pend.clear(); if (u) load(); else { hist = []; ui = []; code = '' } if (isOpen && !u) isOpen = false; if (u) { paint(); setTimeout(resumenMatutino, 1500) } }
    $y('#yfab').hidden = !CUR || isOpen; $y('#ypanel').hidden = !CUR || !isOpen;
  }

  const baseRender = window.render;
  window.render = function () { const r = baseRender.apply(this, arguments); try { sync() } catch (e) { } return r };
  window.Yerleny = { run, send, sync, _state: () => ({ hist, ui }) };
  if (CUR) sync();
})();
