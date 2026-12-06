'use strict';
// Hace de servidor dentro de la página: intercepta fetch('/api/...') y ejecuta las mismas rutas
// (src/api.js) y la misma lógica (src/servicios.js) que la aplicación instalada.
const { abrir } = require('./db');
const { rutas } = require('./api');
const auth = require('./auth');
const { sembrar } = require('./demo-datos');
const { HttpError } = require('./util');

const CLAVE_DB = 'aula-demo-db-v1';
const CLAVE_SESION = 'aula-demo-sesion-v1';
const almacen = {
  leer(k) { try { return localStorage.getItem(k); } catch { return null; } },
  guardar(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento: la demo sigue en memoria */ } },
  borrar(k) { try { localStorage.removeItem(k); } catch { /* nada */ } },
};

const aBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const deBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

let SQL, db, tabla, token, temporizador;

function nuevaBase() {
  db = abrir(SQL);
  sembrar(db, { hash: auth.hashPassword });
  token = '1'; // la demo arranca con la sesión de Dirección iniciada
  tabla = rutas(db);
  guardarYa();
}

function cargar() {
  const guardada = almacen.leer(CLAVE_DB);
  if (guardada) {
    try {
      db = abrir(SQL, deBase64(guardada));
      tabla = rutas(db);
      token = almacen.leer(CLAVE_SESION);
      return;
    } catch { /* copia dañada: se crea otra */ }
  }
  nuevaBase();
}

function guardarYa() {
  clearTimeout(temporizador);
  const bytes = db.sql.export();
  db.exec('PRAGMA foreign_keys = ON;'); // export() reabre la base de datos
  almacen.guardar(CLAVE_DB, aBase64(bytes));
  if (token) almacen.guardar(CLAVE_SESION, token); else almacen.borrar(CLAVE_SESION);
}
const guardarLuego = () => { clearTimeout(temporizador); temporizador = setTimeout(guardarYa, 250); };

const json = (status, cuerpo) => new Response(JSON.stringify(cuerpo), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8' },
});

async function atender(metodo, url, cuerpoTexto) {
  let ruta = null;
  const params = {};
  for (const r of tabla) {
    if (r.metodo !== metodo) continue;
    const m = r.re.exec(url.pathname);
    if (m) { ruta = r; r.claves.forEach((k, i) => { params[k] = Number(m[i + 1]); }); break; }
  }
  if (!ruta) throw new HttpError(404, 'Ruta no encontrada');
  const u = auth.usuarioDeToken(db, token);
  if (!ruta.publica && !u) throw new HttpError(401, 'Sesión no iniciada o caducada');
  if (ruta.rol && u.rol !== ruta.rol) throw new HttpError(403, 'Necesitas permisos de administración');
  let body = {};
  if (metodo !== 'GET' && cuerpoTexto) {
    try { body = JSON.parse(cuerpoTexto) || {}; } catch { throw new HttpError(400, 'JSON no válido'); }
  }
  const ctx = { token, ip: 'demo', setSesion(t) { token = t; } };
  const r = await ruta.fn({ u, p: params, q: url.searchParams, body, ctx });
  if (metodo !== 'GET') guardarLuego();
  if (r && r.csv !== undefined) return new Response(r.csv, { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
  return r && r.status ? json(r.status, r.body) : json(200, r ?? { ok: true });
}

function instalar(listo) {
  const original = window.fetch.bind(window);
  window.fetch = async (entrada, opciones = {}) => {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada.url, location.href);
    if (!url.pathname.startsWith('/api/')) return original(entrada, opciones);
    await listo;
    try {
      return await atender((opciones.method || 'GET').toUpperCase(), url, opciones.body);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      return json(status, { error: status === 500 ? `Error interno: ${e.message}` : e.message });
    }
  };
}

module.exports = {
  iniciar(sqljs, listo) { SQL = sqljs; cargar(); return listo; },
  instalar,
  async restablecer() {
    almacen.borrar(CLAVE_DB);
    almacen.borrar(CLAVE_SESION);
    nuevaBase();
  },
};
