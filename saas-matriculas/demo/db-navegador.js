'use strict';
// Sustituto de src/db.js para la demo: SQLite compilado a JavaScript (sql.js) con la misma interfaz.
const { SCHEMA } = require('./esquema');

const limpia = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));

function envolver(sdb) {
  return {
    sql: sdb,
    exec(sql) { sdb.exec(sql); },
    prepare(sql) {
      return {
        all(...p) {
          const st = sdb.prepare(sql);
          try {
            st.bind(limpia(p));
            const filas = [];
            while (st.step()) filas.push(st.getAsObject());
            return filas;
          } finally { st.free(); }
        },
        get(...p) { return this.all(...p)[0]; },
        run(...p) {
          const st = sdb.prepare(sql);
          try { st.bind(limpia(p)); st.step(); } finally { st.free(); }
          return {
            changes: sdb.getRowsModified(),
            lastInsertRowid: sdb.exec('SELECT last_insert_rowid()')[0].values[0][0],
          };
        },
      };
    },
  };
}

/** Abre una base de datos sql.js (vacía o a partir de bytes guardados) y aplica el esquema. */
function abrir(SQL, bytes) {
  const db = envolver(bytes ? new SQL.Database(bytes) : new SQL.Database());
  db.exec(SCHEMA);
  return db;
}

function transaccion(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { abrir, transaccion };
