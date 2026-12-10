/* Pruebas automáticas de ToPo-CaSa. Uso: npm test
   Sirve el sitio en un servidor local, abre un navegador real (Playwright) y comprueba lo esencial.
   La IA se simula: nunca se llama a Gemini/Anthropic desde las pruebas. */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const CT = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.csv': 'text/csv' };
const results = []; let fails = 0;
const ok = (name, cond, extra = '') => { results.push([cond, name]); if (!cond) fails++; console.log((cond ? '  ✓ ' : '  ✗ ') + name + (cond ? '' : ' ' + extra)) };

const server = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'); if (u.pathname.startsWith('/api/')) { s.writeHead(404); return s.end() }
  const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end() }
  s.writeHead(200, { 'content-type': CT[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f));
});

async function nueva(b, base, errs) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true }); const pg = await ctx.newPage();
  pg.on('pageerror', e => errs.push(e.message)); await pg.goto(base + '/index.html'); await pg.waitForSelector('#lu'); return pg;
}
async function login(pg, u, p) { await pg.fill('#lu', u); await pg.fill('#lp', p); await pg.click('#lf .lbtn'); await pg.waitForSelector('#yfab', { timeout: 8000 }) }

/* ---- Servidor de Yerleny (sin red: fetch simulado) ---- */
async function pruebasServidor() {
  console.log('\nAPI de Yerleny');
  const h = () => { delete require.cache[require.resolve('../api/yerleny.js')]; return require('../api/yerleny.js') };
  const llamar = async (handler, over = {}) => { let st, out = ''; const res = { setHeader() {}, writeHead(s) { st = s }, write(s) { out += s }, end(s) { if (s) out += s }, status(s) { st = s; return this }, json(o) { out += JSON.stringify(o) } };
    await handler({ method: 'POST', headers: { origin: 'https://topocasa.vercel.app', host: 'topocasa.vercel.app', 'x-forwarded-for': '9.9.9.' + Math.floor(Math.random() * 250) }, body: { messages: [{ role: 'user', content: 'hola' }], contexto: { fecha: '2026-01-01', usuario: 'x', rol: 'Topógrafo' } }, socket: {}, ...over }, res); return { st, out } };
  delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  let r = await llamar(h()); ok('sin clave → 503', r.st === 503, r.out);
  r = await llamar(h(), { method: 'GET' }); ok('GET → 405', r.st === 405);
  r = await llamar(h(), { headers: { origin: 'https://malo.example', host: 'topocasa.vercel.app' } }); ok('origen ajeno → 403', r.st === 403, r.out);
  process.env.GEMINI_API_KEY = 'k';
  const real = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hola' }] }, finishReason: 'STOP' }] }) });
  r = await llamar(h()); ok('Gemini simulado → 200 con texto', r.st === 200 && r.out.includes('Hola'), r.out);
  const enc = new TextEncoder();
  global.fetch = async () => ({ ok: true, status: 200, body: new ReadableStream({ start(c) { for (const t of ['Ho', 'la']) c.enqueue(enc.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }) + '\n\n')); c.close() } }) });
  r = await llamar(h(), { body: { stream: true, messages: [{ role: 'user', content: 'hola' }], contexto: { fecha: '2026-01-01', usuario: 'x', rol: 'Topógrafo' } } });
  ok('streaming SSE entrega fragmentos y cierre', r.out.includes('{"t":"Ho"}') && r.out.includes('"done"'), r.out);
  global.fetch = async () => ({ ok: false, status: 400, text: async () => 'API key not valid', json: async () => ({}) });
  r = await llamar(h()); ok('clave inválida → 502', r.st === 502, r.out);
  global.fetch = real; delete process.env.GEMINI_API_KEY;
  ok('definición de herramientas completa', h().TOOLS.length >= 17);
}

/* ---- Navegador ---- */
async function pruebasNavegador(base) {
  const b = await chromium.launch(); const errs = [];
  try {
    console.log('\nAcceso y vistas');
    let pg = await nueva(b, base, errs);
    await pg.fill('#lu', 'jefe.topo'); await pg.fill('#lp', 'mala'); await pg.click('#lf .lbtn'); await pg.waitForTimeout(1500);
    ok('contraseña incorrecta no entra', await pg.locator('#yfab').count() === 0);
    await pg.fill('#lp', 'Topo2026!'); await pg.click('#lf .lbtn'); await pg.waitForSelector('#yfab', { timeout: 8000 });
    ok('jefe de departamento entra', true);
    for (const v of ['proyectos', 'equipos', 'reportes', 'alertas']) { const e = await pg.evaluate(v => { try { return typeof V[v] } catch (e) { return 'x' } }, v); if (e === 'function') ok('vista ' + v + ' se dibuja', await pg.evaluate(v => { S.view = v; render(); return document.body.innerText.length > 200 }, v)) }

    console.log('\nPermisos por rol');
    const pg2 = await nueva(b, base, errs); await login(pg2, 'gerencia', 'Consulta2026!');
    ok('«Solo consulta» no puede crear proyectos', await pg2.evaluate(() => !canDo('p-new')) && await pg.evaluate(() => canDo('p-new')));
    const pg3 = await nueva(b, base, errs); await login(pg3, 'lreynoso', 'Plano2026!');
    ok('Dibujante no gestiona costos', await pg3.evaluate(() => !canDo('k-add')));

    console.log('\nInformes y equipos');
    ok('informe de proyecto genera HTML con costos', await pg.evaluate(() => { const h = informeHTML(S.P[0]); return /Costos|costos/.test(h) && h.length > 800 }));
    ok('mapa SVG de puntos', await pg.evaluate(() => /<svg/.test(mapaSVG([['A', 200, 100, 10], ['B', 260, 150, 12]]) || '')));
    ok('CSV de equipos se importa', await pg.evaluate(() => typeof parseCSV === 'function' && parseCSV('a;b\n1;2').length >= 1));

    console.log('\nYerleny (modelo simulado)');
    const bodies = []; let n = 0;
    const guion = [
      { __sse: [{ t: 'Hola, ' }, { t: 'soy Yerleny.' }, { done: { content: [{ type: 'text', text: 'Hola, soy Yerleny.' }], stop_reason: 'end_turn' } }] },
      { content: [{ type: 'tool_use', id: 'consultar~a', name: 'consultar', input: { que: 'proyectos' } }], stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Listo.' }], stop_reason: 'end_turn' }];
    await pg.route('**/api/yerleny', async r => { bodies.push(JSON.parse(r.request().postData())); const x = guion[n++] || guion[2];
      if (x.__sse) return r.fulfill({ status: 200, contentType: 'text/event-stream', body: x.__sse.map(o => 'data: ' + JSON.stringify(o) + '\n\n').join('') });
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) }) });
    await pg.click('#yfab'); await pg.fill('#yin', 'hola'); await pg.press('#yin', 'Enter'); await pg.waitForTimeout(1200);
    ok('respuesta en streaming se muestra', (await pg.locator('.ym.b').allInnerTexts()).some(t => t.includes('soy Yerleny')));
    ok('la petición pide stream y lleva contexto', bodies[0] && bodies[0].stream === true && bodies[0].contexto.rol === 'Jefe de departamento');
    await pg.fill('#yin', 'lista los proyectos'); await pg.press('#yin', 'Enter'); await pg.waitForTimeout(1500);
    ok('ejecuta herramienta y devuelve resultado al modelo', bodies.length >= 3 && JSON.stringify(bodies[2].messages).includes('tool_result'));
    const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#yclip')]);
    await fc.setFiles([{ name: 'n.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2\n') }]);
    await pg.fill('#yin', 'resume'); await pg.press('#yin', 'Enter'); await pg.waitForTimeout(1200);
    ok('archivo de texto adjunto va en el mensaje', JSON.stringify(bodies.at(-1).messages.at(-1)).includes('1;2'));

    console.log('\nUso sin conexión (PWA)');
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const pp = await ctx.newPage(); pp.on('pageerror', e => errs.push(e.message));
    await pp.goto(base + '/index.html'); await pp.waitForSelector('#lu'); await pp.waitForFunction(() => navigator.serviceWorker.ready.then(() => true)); await pp.waitForTimeout(1500);
    await ctx.setOffline(true); await pp.reload(); await pp.waitForSelector('#lu', { timeout: 8000 });
    ok('recarga sin red desde la caché', true);
    ok('aviso de «sin conexión» visible', await pp.evaluate(() => { const o = document.querySelector('#offline'); return !!o && getComputedStyle(o).display !== 'none' }));
    await ctx.setOffline(false);

    ok('sin errores de JavaScript en la página', errs.length === 0, JSON.stringify(errs));
  } finally { await b.close() }
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port;
  try { await pruebasServidor(); await pruebasNavegador(base) } catch (e) { fails++; console.log('  ✗ error inesperado:', e.message) }
  server.close(); console.log(`\n${results.length - fails} de ${results.length} pruebas correctas`); process.exit(fails ? 1 : 0);
})();
