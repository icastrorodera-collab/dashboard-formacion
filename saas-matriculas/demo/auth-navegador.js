'use strict';
// Sustituto de src/auth.js para la demo. No hay servidor: la «sesión» es el id del usuario en memoria.
// No es seguro y no lo pretende; la versión instalada usa scrypt y tokens aleatorios.
module.exports = {
  hashPassword: (p) => `demo$${p}`,
  verificarPassword: (p, h) => h === `demo$${p}`,
  crearSesion: (db, usuarioId) => String(usuarioId),
  usuarioDeToken(db, token) {
    if (!token) return null;
    return db.prepare(`SELECT id, academia_id, nombre, email, rol FROM usuarios
      WHERE id = ? AND activo = 1`).get(Number(token)) || null;
  },
  cerrarSesion() {},
  limitarLogin: () => true,
  resetearLogin() {},
  DURACION_SESION_MS: 12 * 3600 * 1000,
};
