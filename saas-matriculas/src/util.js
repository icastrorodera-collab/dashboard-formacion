'use strict';
// Utilidades de dinero, fechas y validación.

const TZ = (typeof process !== 'undefined' && process.env.TZ_ACADEMIA) || 'Europe/Madrid';

class HttpError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

/** Fecha de hoy (YYYY-MM-DD) en la zona horaria de la academia. */
function hoy() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
}

function esFecha(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = s.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

/** Suma n meses a (año, mes) y devuelve la fecha con el día indicado (1-28). */
function fechaMes(anio, mes0, dia) {
  const f = new Date(Date.UTC(anio, mes0, dia));
  return f.toISOString().slice(0, 10);
}

/**
 * Convierte importes en euros a céntimos. Acepta número (80.5) o texto español («80,50», «1.200,00»).
 * Devuelve un entero o lanza HttpError.
 */
function aCentimos(valor, campo = 'importe') {
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) throw new HttpError(400, `${campo} no es válido`);
    return Math.round(valor * 100);
  }
  if (typeof valor !== 'string' || !valor.trim()) throw new HttpError(400, `${campo} es obligatorio`);
  let s = valor.trim().replace(/\s|€/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new HttpError(400, `${campo} no es válido`);
  return Math.round(Number(s) * 100);
}

function formatoEuros(cent) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(cent / 100);
}

/** Lee un texto opcional, recortado y con longitud máxima. */
function texto(v, max = 500) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.slice(0, max);
}

function obligatorio(v, campo, max = 200) {
  const s = texto(v, max);
  if (!s) throw new HttpError(400, `El campo «${campo}» es obligatorio`);
  return s;
}

function entero(v, campo, { min = -Infinity, max = Infinity, defecto } = {}) {
  if ((v === undefined || v === null || v === '') && defecto !== undefined) return defecto;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `El campo «${campo}» debe ser un número entero entre ${min} y ${max}`);
  }
  return n;
}

function fecha(v, campo, { opcional = false } = {}) {
  if ((v === undefined || v === null || v === '') && opcional) return null;
  if (!esFecha(v)) throw new HttpError(400, `El campo «${campo}» debe ser una fecha válida (AAAA-MM-DD)`);
  return v;
}

function email(v, { opcional = false } = {}) {
  const s = texto(v, 200);
  if (!s) {
    if (opcional) return null;
    throw new HttpError(400, 'El email es obligatorio');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new HttpError(400, 'El email no es válido');
  return s.toLowerCase();
}

/** Valida DNI/NIE español (letra de control). */
function dniValido(s) {
  const v = String(s).toUpperCase().replace(/[\s-]/g, '');
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(v);
  if (!m) return false;
  const pref = { '': '', X: '0', Y: '1', Z: '2' }[m[1]];
  const num = Number(pref + m[2]);
  return 'TRWAGMYFPDXBNJZSQVHLCKE'[num % 23] === m[3];
}

function csv(filas, columnas) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    // Evita inyección de fórmulas al abrir el CSV en hojas de cálculo.
    const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  };
  const cab = columnas.map((c) => esc(c.titulo)).join(';');
  const cuerpo = filas.map((f) => columnas.map((c) => esc(c.valor(f))).join(';'));
  return '﻿' + [cab, ...cuerpo].join('\r\n') + '\r\n';
}

module.exports = {
  HttpError, hoy, esFecha, fechaMes, aCentimos, formatoEuros,
  texto, obligatorio, entero, fecha, email, dniValido, csv, TZ,
};
