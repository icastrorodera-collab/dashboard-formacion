'use strict';
// Servidor HTTP sin dependencias: API JSON + ficheros estáticos de public/.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { abrir } = require('./db');
const { rutas } = require('./api');
const auth = require('./auth');
const { HttpError } = require('./util');

const PUBLIC = path.join(__dirname, '..', 'public');
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
};
const COOKIE = 'sid';
const MAX_BODY = 1024 * 1024;

const CABECERAS_SEGURIDAD = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function leerCookies(req) {
  const out = {};
  for (const parte of (req.headers.cookie || '').split(';')) {
    const i = parte.indexOf('=');
    if (i > 0) out[parte.slice(0, i).trim()] = decodeURIComponent(parte.slice(i + 1).trim());
  }
  return out;
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const trozos = [];
    req.on('data', (c) => {
      tam += c.length;
      if (tam > MAX_BODY) { reject(new HttpError(413, 'Petición demasiado grande')); req.destroy(); return; }
      trozos.push(c);
    });
    req.on('end', () => {
      if (!trozos.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(trozos).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(new HttpError(400, 'JSON no válido')); }
    });
    req.on('error', reject);
  });
}

function crearServidor({ db = abrir(process.env.DB_PATH || path.join(__dirname, '..', 'data', 'academia.db')),
  seguro = process.env.NODE_ENV === 'production' } = {}) {
  const tabla = rutas(db);

  async function api(req, res, url) {
    const metodo = req.method;
    let ruta = null;
    let params = {};
    for (const r of tabla) {
      if (r.metodo !== metodo) continue;
      const m = r.re.exec(url.pathname);
      if (m) { ruta = r; r.claves.forEach((k, i) => { params[k] = Number(m[i + 1]); }); break; }
    }
    if (!ruta) {
      const existe = tabla.some((r) => r.re.test(url.pathname));
      throw new HttpError(existe ? 405 : 404, existe ? 'Método no permitido' : 'Ruta no encontrada');
    }

    // Protección CSRF: las peticiones que modifican datos deben ser JSON y del mismo origen.
    if (metodo !== 'GET') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
        throw new HttpError(415, 'Se esperaba application/json');
      }
      const origen = req.headers.origin;
      if (origen) {
        let host = null;
        try { host = new URL(origen).host; } catch { /* origen «null» u otro no válido */ }
        if (host !== req.headers.host) throw new HttpError(403, 'Origen no permitido');
      }
    }

    const token = leerCookies(req)[COOKIE];
    const u = auth.usuarioDeToken(db, token);
    if (!ruta.publica && !u) throw new HttpError(401, 'Sesión no iniciada o caducada');
    if (ruta.rol && u.rol !== ruta.rol) throw new HttpError(403, 'Necesitas permisos de administración');

    let cookie = null;
    const ctx = {
      token,
      ip: req.socket.remoteAddress,
      setSesion(t) {
        const attrs = `Path=/; HttpOnly; SameSite=Lax${seguro ? '; Secure' : ''}`;
        cookie = t
          ? `${COOKIE}=${t}; ${attrs}; Max-Age=${auth.DURACION_SESION_MS / 1000}`
          : `${COOKIE}=; ${attrs}; Max-Age=0`;
      },
    };
    const body = metodo === 'GET' ? {} : await leerCuerpo(req);
    const resultado = await ruta.fn({ u, p: params, q: url.searchParams, body, ctx });
    if (cookie) res.setHeader('Set-Cookie', cookie);

    if (resultado && resultado.csv !== undefined) {
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${resultado.nombre}"`,
        'Cache-Control': 'no-store',
      });
      return res.end(resultado.csv);
    }
    const status = resultado && resultado.status ? resultado.status : 200;
    const cuerpo = resultado && resultado.status ? resultado.body : resultado;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(cuerpo ?? { ok: true }));
  }

  function estatico(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // SPA
    const fichero = path.normalize(path.join(PUBLIC, rel));
    if (!fichero.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(fichero, (err, datos) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
      res.writeHead(200, {
        'Content-Type': TIPOS[path.extname(fichero)] || 'application/octet-stream',
        'Cache-Control': path.extname(fichero) === '.html' ? 'no-cache' : 'public, max-age=300',
      });
      res.end(datos);
    });
  }

  const servidor = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(CABECERAS_SEGURIDAD)) res.setHeader(k, v);
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return estatico(req, res, url);
    }
    try {
      await api(req, res, url);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: status === 500 ? 'Error interno del servidor' : e.message }));
      }
    }
  });
  servidor.db = db;
  return servidor;
}

if (require.main === module) {
  const puerto = Number(process.env.PORT) || 3000;
  crearServidor().listen(puerto, () => {
    console.log(`Gestión de matrículas y pagos en http://localhost:${puerto}`);
  });
}

module.exports = { crearServidor };
