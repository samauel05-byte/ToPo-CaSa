/* Presencia en línea de ToPo-CaSa. Solo el Administrador recibe la lista (quién está conectado,
   desde cuándo y los últimos accesos/salidas). Los demás usuarios envían su señal pero no ven nada.
   Se guarda en memoria (sin base de datos): en Vercel puede reiniciarse y se rehace en segundos. */
const VIVO = 50e3, MAX = 300, MAX_EV = 40;
const gente = new Map(), eventos = [];
const limpia = (s, n) => String(s ?? '').replace(/[^\p{L}\p{N} .,_@:\-/()]/gu, '').slice(0, n);
const evento = (v, tipo, t) => { eventos.unshift({ u: v.u, n: v.n, rol: v.rol, tipo, t }); if (eventos.length > MAX_EV) eventos.length = MAX_EV };

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'origen' }) } catch { return res.status(403).json({ error: 'origen' }) } }
  if (req.method !== 'POST') return res.status(405).json({ error: 'metodo' });
  const ahora = Date.now();
  for (const [k, v] of gente) if (ahora - v.t > VIVO) { evento(v, 'salió', v.t); gente.delete(k) }
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b) } catch { b = {} } }
  b = b || {};
  const u = limpia(b.u, 40); if (!u) return res.status(400).json({ error: 'cuerpo' });
  if (b.bye) { const v = gente.get(u); if (v) { evento(v, 'salió', ahora); gente.delete(u) } }
  else if (gente.has(u) || gente.size < MAX) {
    const v = gente.get(u);
    const nuevo = { u, n: limpia(b.n, 60), rol: limpia(b.rol, 30), mod: limpia(b.mod, 20), t: ahora, desde: v ? v.desde : ahora };
    if (!v) evento(nuevo, 'entró', ahora);
    gente.set(u, nuevo);
  }
  if (limpia(b.rol, 30) !== 'Administrador') return res.status(200).json({ ok: true });
  return res.status(200).json({
    ahora,
    en_linea: [...gente.values()].map(v => ({ u: v.u, n: v.n, rol: v.rol, mod: v.mod, desde: v.desde })),
    eventos
  });
};
