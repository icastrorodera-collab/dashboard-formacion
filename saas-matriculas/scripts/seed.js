'use strict';
// Crea una academia de demostración con cursos, alumnos, matrículas y pagos ficticios.
// Uso: npm run seed   (borra y recrea data/academia.db salvo que se indique DB_PATH)
const fs = require('node:fs');
const path = require('node:path');
const { abrir } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { sembrar } = require('../src/demo-datos');

const ruta = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'academia.db');
for (const ext of ['', '-wal', '-shm']) fs.rmSync(ruta + ext, { force: true });
const db = abrir(ruta);

sembrar(db, { hash: hashPassword });

const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
console.log(`Base de datos de demostración creada en ${ruta}`);
console.log(`  ${n('cursos')} cursos · ${n('alumnos')} alumnos · ${n('matriculas')} matrículas · ${n('cuotas')} cuotas · ${n('pagos')} pagos`);
console.log('  Acceso: demo@academia.test / demo1234  (admin)');
console.log('          secretaria@academia.test / demo1234  (secretaría)');
