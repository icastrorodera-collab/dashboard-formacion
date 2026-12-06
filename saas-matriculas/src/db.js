'use strict';
// Capa de datos: SQLite integrado en Node (node:sqlite), sin dependencias externas.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS academias (
  id            INTEGER PRIMARY KEY,
  nombre        TEXT NOT NULL,
  cif           TEXT,
  email         TEXT,
  telefono      TEXT,
  direccion     TEXT,
  serie_recibos TEXT NOT NULL DEFAULT 'R',
  ultimo_recibo INTEGER NOT NULL DEFAULT 0,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS usuarios (
  id            INTEGER PRIMARY KEY,
  academia_id   INTEGER NOT NULL REFERENCES academias(id) ON DELETE CASCADE,
  nombre        TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  rol           TEXT NOT NULL CHECK (rol IN ('admin','secretaria')),
  activo        INTEGER NOT NULL DEFAULT 1,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash  TEXT PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_en   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alumnos (
  id               INTEGER PRIMARY KEY,
  academia_id      INTEGER NOT NULL REFERENCES academias(id) ON DELETE CASCADE,
  nombre           TEXT NOT NULL,
  apellidos        TEXT NOT NULL DEFAULT '',
  dni              TEXT,
  email            TEXT,
  telefono         TEXT,
  fecha_nacimiento TEXT,
  direccion        TEXT,
  tutor_nombre     TEXT,
  tutor_telefono   TEXT,
  iban             TEXT,
  notas            TEXT,
  activo           INTEGER NOT NULL DEFAULT 1,
  creado_en        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_alumnos_academia ON alumnos(academia_id);

CREATE TABLE IF NOT EXISTS cursos (
  id                     INTEGER PRIMARY KEY,
  academia_id            INTEGER NOT NULL REFERENCES academias(id) ON DELETE CASCADE,
  nombre                 TEXT NOT NULL,
  descripcion            TEXT,
  fecha_inicio           TEXT NOT NULL,
  fecha_fin              TEXT,
  plazas                 INTEGER,
  importe_matricula_cent INTEGER NOT NULL DEFAULT 0,
  importe_cuota_cent     INTEGER NOT NULL DEFAULT 0,
  num_cuotas             INTEGER NOT NULL DEFAULT 1,
  dia_cobro              INTEGER NOT NULL DEFAULT 5 CHECK (dia_cobro BETWEEN 1 AND 28),
  activo                 INTEGER NOT NULL DEFAULT 1,
  creado_en              TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cursos_academia ON cursos(academia_id);

CREATE TABLE IF NOT EXISTS matriculas (
  id            INTEGER PRIMARY KEY,
  academia_id   INTEGER NOT NULL REFERENCES academias(id) ON DELETE CASCADE,
  alumno_id     INTEGER NOT NULL REFERENCES alumnos(id),
  curso_id      INTEGER NOT NULL REFERENCES cursos(id),
  fecha_alta    TEXT NOT NULL,
  fecha_baja    TEXT,
  estado        TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','baja','finalizada')),
  descuento_pct INTEGER NOT NULL DEFAULT 0 CHECK (descuento_pct BETWEEN 0 AND 100),
  notas         TEXT,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_matriculas_academia ON matriculas(academia_id);
CREATE INDEX IF NOT EXISTS idx_matriculas_alumno ON matriculas(alumno_id);
CREATE INDEX IF NOT EXISTS idx_matriculas_curso ON matriculas(curso_id);

CREATE TABLE IF NOT EXISTS cuotas (
  id                INTEGER PRIMARY KEY,
  academia_id       INTEGER NOT NULL REFERENCES academias(id) ON DELETE CASCADE,
  matricula_id      INTEGER NOT NULL REFERENCES matriculas(id) ON DELETE CASCADE,
  concepto          TEXT NOT NULL,
  importe_cent      INTEGER NOT NULL CHECK (importe_cent >= 0),
  fecha_vencimiento TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','pagada','anulada')),
  creado_en         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cuotas_academia ON cuotas(academia_id, estado, fecha_vencimiento);
CREATE INDEX IF NOT EXISTS idx_cuotas_matricula ON cuotas(matricula_id);

CREATE TABLE IF NOT EXISTS pagos (
  id            INTEGER PRIMARY KEY,
  academia_id   INTEGER NOT NULL REFERENCES academias(id) ON DELETE CASCADE,
  cuota_id      INTEGER NOT NULL REFERENCES cuotas(id) ON DELETE CASCADE,
  numero_recibo TEXT NOT NULL,
  importe_cent  INTEGER NOT NULL CHECK (importe_cent > 0),
  fecha         TEXT NOT NULL,
  metodo        TEXT NOT NULL CHECK (metodo IN ('efectivo','tarjeta','transferencia','bizum','domiciliacion')),
  referencia    TEXT,
  anulado       INTEGER NOT NULL DEFAULT 0,
  usuario_id    INTEGER REFERENCES usuarios(id),
  creado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (academia_id, numero_recibo)
);
CREATE INDEX IF NOT EXISTS idx_pagos_academia ON pagos(academia_id, fecha);
CREATE INDEX IF NOT EXISTS idx_pagos_cuota ON pagos(cuota_id);

-- Cuotas con lo pagado y lo pendiente ya calculados, y los nombres de alumno y curso.
CREATE VIEW IF NOT EXISTS v_cuotas AS
SELECT c.*,
       COALESCE(pg.pagado, 0)                  AS pagado_cent,
       c.importe_cent - COALESCE(pg.pagado, 0) AS pendiente_cent,
       m.alumno_id, m.curso_id, m.estado AS estado_matricula,
       TRIM(a.nombre || ' ' || a.apellidos)    AS alumno,
       a.email AS alumno_email, a.telefono AS alumno_telefono,
       cu.nombre                               AS curso
  FROM cuotas c
  JOIN matriculas m ON m.id = c.matricula_id
  JOIN alumnos a    ON a.id = m.alumno_id
  JOIN cursos cu    ON cu.id = m.curso_id
  LEFT JOIN (SELECT cuota_id, SUM(importe_cent) AS pagado
               FROM pagos WHERE anulado = 0 GROUP BY cuota_id) pg ON pg.cuota_id = c.id;
`;

function abrir(ruta) {
  if (ruta !== ':memory:') fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  if (ruta !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

/** Ejecuta fn dentro de una transacción; deshace si lanza. */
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
