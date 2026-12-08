/* Presencia en línea de ToPo-CaSa: quién tiene la aplicación abierta ahora.
   Guarda en memoria (sin base de datos) solo usuario, nombre, rol, módulo y última señal.
   En Vercel la memoria puede reiniciarse: entonces la lista se rehace sola en segundos. */
const VIVO = 50e3, MAX = 300;
const gente = new Map();
const limpia = (s, n) => String(s ?? '').replace(/[^\p{L}\p{N} .,_@:\-/()]/gu, '').slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'origen' }) } catch { return res.status(403).json({ error: 'origen' }) } }
  const ahora = Date.now();
  for (const [k, v] of gente) if (ahora - v.t > VIVO) gente.delete(k);
  if (req.method === 'POST') {
    let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b) } catch { b = {} } }
    b = b || {};
    const u = limpia(b.u, 40); if (!u) return res.status(400).json({ error: 'cuerpo' });
    if (b.bye) gente.delete(u);
    else if (gente.has(u) || gente.size < MAX) gente.set(u, { u, n: limpia(b.n, 60), rol: limpia(b.rol, 30), mod: limpia(b.mod, 20), t: ahora });
  } else if (req.method !== 'GET') return res.status(405).json({ error: 'metodo' });
  return res.status(200).json({ ahora, en_linea: [...gente.values()].map(v => ({ u: v.u, n: v.n, rol: v.rol, mod: v.mod, hace: Math.round((ahora - v.t) / 1000) })) });
};
