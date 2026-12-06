'use strict';
// Crea una academia de demostración con cursos, alumnos, matrículas y pagos ficticios.
// Uso: npm run seed   (borra y recrea data/academia.db salvo que se indique DB_PATH)
const fs = require('node:fs');
const path = require('node:path');
const { abrir } = require('../src/db');
const { hashPassword } = require('../src/auth');
const svc = require('../src/servicios');
const { hoy } = require('../src/util');

const ruta = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'academia.db');
for (const ext of ['', '-wal', '-shm']) fs.rmSync(ruta + ext, { force: true });
const db = abrir(ruta);

// Generador pseudoaleatorio determinista para que la demo sea reproducible.
let semilla = 42;
const azar = () => ((semilla = (semilla * 16807) % 2147483647) - 1) / 2147483646;
const elige = (arr) => arr[Math.floor(azar() * arr.length)];
const dni = () => {
  const n = 10000000 + Math.floor(azar() * 89999999);
  return `${n}${'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23]}`;
};

const academiaId = Number(db.prepare(`INSERT INTO academias (nombre, cif, email, telefono, direccion, serie_recibos)
  VALUES ('Academia Demo', 'B00000000', 'secretaria@academia-demo.test', '910 000 000',
  'Calle Ejemplo 1, 28001 Madrid', 'R')`).run().lastInsertRowid);
const adminId = Number(db.prepare(`INSERT INTO usuarios (academia_id, nombre, email, password_hash, rol)
  VALUES (?, 'Dirección Demo', 'demo@academia.test', ?, 'admin')`).run(academiaId, hashPassword('demo1234')).lastInsertRowid);
db.prepare(`INSERT INTO usuarios (academia_id, nombre, email, password_hash, rol)
  VALUES (?, 'Secretaría Demo', 'secretaria@academia.test', ?, 'secretaria')`).run(academiaId, hashPassword('demo1234'));

const anio = Number(hoy().slice(0, 4)) - (Number(hoy().slice(5, 7)) < 9 ? 1 : 0);
const cursos = [
  ['Inglés B1 · Curso ' + anio + '-' + (anio + 1 - 2000), `${anio}-09-15`, `${anio + 1}-06-20`, 12, 4000, 6500, 10, 5],
  ['Inglés B2 First · Curso ' + anio + '-' + (anio + 1 - 2000), `${anio}-09-15`, `${anio + 1}-06-20`, 10, 4000, 7500, 10, 5],
  ['Refuerzo de Matemáticas ESO', `${anio}-10-01`, `${anio + 1}-05-31`, 8, 2500, 5500, 8, 1],
  ['Preparación Selectividad (PAU)', `${anio}-10-01`, `${anio + 1}-05-31`, 15, 3000, 9000, 8, 1],
  ['Programación con Python (intensivo)', `${anio}-11-03`, `${anio}-12-19`, 12, 0, 18000, 2, 3],
].map(([nombre, ini, fin, plazas, mat, cuota, n, dia]) => Number(db.prepare(`INSERT INTO cursos
  (academia_id, nombre, fecha_inicio, fecha_fin, plazas, importe_matricula_cent, importe_cuota_cent, num_cuotas, dia_cobro)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(academiaId, nombre, ini, fin, plazas, mat, cuota, n, dia).lastInsertRowid));

const nombres = ['Lucía', 'Hugo', 'Martina', 'Mateo', 'Sofía', 'Leo', 'Valeria', 'Daniel', 'Paula', 'Álvaro',
  'Julia', 'Pablo', 'Carla', 'Manuel', 'Emma', 'Adrián', 'Noa', 'Mario', 'Sara', 'Diego', 'Alba', 'Javier',
  'Claudia', 'Marcos', 'Irene', 'Bruno'];
const apellidos = ['García', 'Martín', 'López', 'Sánchez', 'Pérez', 'Gómez', 'Fernández', 'Ruiz', 'Díaz', 'Moreno',
  'Álvarez', 'Romero', 'Navarro', 'Torres', 'Domínguez', 'Gil', 'Vázquez', 'Serrano', 'Ramos', 'Blanco'];

const alumnos = nombres.map((n, i) => {
  const ap = `${elige(apellidos)} ${elige(apellidos)}`;
  const menor = i % 3 === 0;
  return Number(db.prepare(`INSERT INTO alumnos (academia_id, nombre, apellidos, dni, email, telefono,
    fecha_nacimiento, tutor_nombre, tutor_telefono) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    academiaId, n, ap, menor ? null : dni(),
    `${n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}.${i}@correo.test`,
    `6${String(Math.floor(azar() * 1e8)).padStart(8, '0')}`,
    menor ? `${anio - 14}-0${1 + (i % 9)}-1${i % 9}` : `${anio - 25 - (i % 15)}-0${1 + (i % 9)}-2${i % 8}`,
    menor ? `${elige(nombres)} ${ap.split(' ')[0]}` : null,
    menor ? `6${String(Math.floor(azar() * 1e8)).padStart(8, '0')}` : null,
  ).lastInsertRowid);
});

const metodos = ['domiciliacion', 'domiciliacion', 'transferencia', 'tarjeta', 'efectivo', 'bizum'];
const h = hoy();
alumnos.forEach((alumnoId, i) => {
  const elegidos = [cursos[i % cursos.length]];
  if (i % 4 === 0) elegidos.push(cursos[(i + 2) % cursos.length]);
  for (const cursoId of elegidos) {
    const curso = db.prepare('SELECT * FROM cursos WHERE id = ?').get(cursoId);
    const alta = i % 7 === 6 ? `${anio}-11-0${1 + (i % 8)}` : curso.fecha_inicio.slice(0, 8) + '0' + (1 + (i % 9));
    let matriculaId;
    try {
      matriculaId = svc.crearMatricula(db, academiaId, {
        alumnoId, cursoId, fechaAlta: alta < h ? alta : h, descuentoPct: i % 5 === 0 ? 10 : 0, notas: null,
      });
    } catch { continue; } // curso completo
    // Pagar casi todas las cuotas vencidas; algunos alumnos quedan con impagos.
    const moroso = i % 6 === 5;
    const cuotas = db.prepare(`SELECT * FROM cuotas WHERE matricula_id = ? AND fecha_vencimiento <= ? ORDER BY fecha_vencimiento`)
      .all(matriculaId, h);
    cuotas.forEach((c, k) => {
      if (moroso && k >= cuotas.length - 2) return;
      const dias = Math.floor(azar() * 6);
      const f = new Date(Date.parse(c.fecha_vencimiento) + dias * 864e5).toISOString().slice(0, 10);
      svc.registrarPago(db, academiaId, adminId, {
        cuotaId: c.id, importeCent: undefined, fecha: f < h ? f : h, metodo: elige(metodos), referencia: null,
      });
    });
  }
});

// Una baja para que se vea el flujo.
const m = db.prepare(`SELECT id, fecha_alta FROM matriculas WHERE estado = 'activa' ORDER BY id DESC LIMIT 1`).get();
if (m) svc.bajaMatricula(db, academiaId, m.id, h);

const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
console.log(`Base de datos de demostración creada en ${ruta}`);
console.log(`  ${n('cursos')} cursos · ${n('alumnos')} alumnos · ${n('matriculas')} matrículas · ${n('cuotas')} cuotas · ${n('pagos')} pagos`);
console.log('  Acceso: demo@academia.test / demo1234  (admin)');
console.log('          secretaria@academia.test / demo1234  (secretaría)');
