// Edge Function "usuarios": alta de usuarios con la llave de servicio (nunca expuesta al navegador).
//  - request:   cualquiera solicita cuenta (queda pendiente de aprobación)
//  - create:    el jefe crea un usuario activo
//  - reset:     el jefe restablece la contraseña de un usuario
//  - bootstrap: crea el primer jefe (solo si no hay perfiles y con BOOTSTRAP_TOKEN)
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-bootstrap-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { ...cors, 'Content-Type': 'application/json' } });
const ROLES = ['Jefe de departamento', 'Topógrafo', 'Dibujante', 'Solo consulta'];
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const mail = (u: string) => `${u}@topocasa.app`;

async function caller(req: Request) {
  const t = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  if (!data?.user) return null;
  const { data: p } = await admin.from('profiles').select('rol,activo,pendiente').eq('id', data.user.id).single();
  return p && p.activo && !p.pendiente ? { id: data.user.id, rol: p.rol as string } : null;
}

function check(b: any, needUser = true) {
  const username = String(b.username || '').trim().toLowerCase();
  const nombre = String(b.nombre || '').trim();
  const password = String(b.password || '');
  if (needUser && !/^[a-z0-9._-]{3,20}$/.test(username)) return { error: 'Usuario: 3 a 20 caracteres (letras, números, . _ -)' };
  if (needUser && (nombre.length < 2 || nombre.length > 80)) return { error: 'Escribe el nombre completo' };
  if (password.length < 8 || password.length > 72) return { error: 'La contraseña debe tener entre 8 y 72 caracteres' };
  return { username, nombre, password };
}

async function createUser(v: any, rol: string, activo: boolean, pendiente: boolean) {
  const { data, error } = await admin.auth.admin.createUser({ email: mail(v.username), password: v.password, email_confirm: true });
  if (error || !data?.user) return { ok: false, error: /already|registered|exists/i.test(error?.message || '') ? 'Ese usuario ya existe' : 'No se pudo crear el usuario' };
  const { error: e2 } = await admin.from('profiles').insert({ id: data.user.id, username: v.username, nombre: v.nombre, rol, activo, pendiente });
  if (e2) { await admin.auth.admin.deleteUser(data.user.id); return { ok: false, error: 'Ese usuario ya existe' }; }
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    switch (b.action) {
      case 'request': {
        const v: any = check(b); if (v.error) return json({ ok: false, error: v.error });
        const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('pendiente', true);
        if ((count ?? 0) >= 50) return json({ ok: false, error: 'Hay demasiadas solicitudes pendientes. Contacta a la jefatura.' });
        return json(await createUser(v, 'Solo consulta', false, true));
      }
      case 'create': {
        const me = await caller(req);
        if (me?.rol !== 'Jefe de departamento') return json({ ok: false, error: 'No autorizado' });
        const v: any = check(b); if (v.error) return json({ ok: false, error: v.error });
        const rol = ROLES.includes(b.rol) ? b.rol : 'Solo consulta';
        return json(await createUser(v, rol, true, false));
      }
      case 'reset': {
        const me = await caller(req);
        if (me?.rol !== 'Jefe de departamento') return json({ ok: false, error: 'No autorizado' });
        const v: any = check(b, false); if (v.error) return json({ ok: false, error: v.error });
        const { error } = await admin.auth.admin.updateUserById(String(b.user_id), { password: v.password });
        return json(error ? { ok: false, error: 'No se pudo cambiar la contraseña' } : { ok: true });
      }
      case 'bootstrap': {
        const tok = Deno.env.get('BOOTSTRAP_TOKEN');
        if (!tok || req.headers.get('x-bootstrap-token') !== tok) return json({ ok: false, error: 'No autorizado' });
        const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true });
        if ((count ?? 0) > 0) return json({ ok: false, error: 'Ya existe un usuario' });
        const v: any = check(b); if (v.error) return json({ ok: false, error: v.error });
        return json(await createUser(v, 'Jefe de departamento', true, false));
      }
      default: return json({ ok: false, error: 'Acción no válida' });
    }
  } catch (_) {
    return json({ ok: false, error: 'Solicitud no válida' });
  }
});
