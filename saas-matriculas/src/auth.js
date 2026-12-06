'use strict';
// Contraseñas (scrypt) y sesiones con token opaco guardado como hash.
const crypto = require('node:crypto');

const DURACION_SESION_MS = 1000 * 60 * 60 * 12; // 12 horas

function hashPassword(password) {
  const sal = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, sal, 64);
  return `scrypt$${sal.toString('hex')}$${hash.toString('hex')}`;
}

function verificarPassword(password, guardado) {
  const [alg, salHex, hashHex] = String(guardado).split('$');
  if (alg !== 'scrypt' || !salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const calculado = crypto.scryptSync(password, Buffer.from(salHex, 'hex'), esperado.length);
  return crypto.timingSafeEqual(esperado, calculado);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function crearSesion(db, usuarioId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sesiones WHERE expira_en < ?').run(Date.now());
  db.prepare('INSERT INTO sesiones (token_hash, usuario_id, expira_en) VALUES (?, ?, ?)')
    .run(sha256(token), usuarioId, Date.now() + DURACION_SESION_MS);
  return token;
}

function usuarioDeToken(db, token) {
  if (!token) return null;
  const fila = db.prepare(`
    SELECT u.id, u.academia_id, u.nombre, u.email, u.rol, s.expira_en
      FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token_hash = ? AND u.activo = 1`).get(sha256(token));
  if (!fila || fila.expira_en < Date.now()) return null;
  delete fila.expira_en;
  return fila;
}

function cerrarSesion(db, token) {
  if (token) db.prepare('DELETE FROM sesiones WHERE token_hash = ?').run(sha256(token));
}

/** Limitador sencillo de intentos de login por IP+email (en memoria). */
const intentos = new Map();
function limitarLogin(clave) {
  const ahora = Date.now();
  const ventana = 15 * 60 * 1000;
  const reg = intentos.get(clave) || { n: 0, desde: ahora };
  if (ahora - reg.desde > ventana) { reg.n = 0; reg.desde = ahora; }
  reg.n += 1;
  intentos.set(clave, reg);
  return reg.n <= 10;
}
function resetearLogin(clave) { intentos.delete(clave); }

module.exports = {
  hashPassword, verificarPassword, crearSesion, usuarioDeToken, cerrarSesion,
  limitarLogin, resetearLogin, DURACION_SESION_MS,
};
