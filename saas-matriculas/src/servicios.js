'use strict';
// Lógica de negocio: plan de cuotas, cobros, bajas.
const { transaccion } = require('./db');
const { HttpError, fechaMes, hoy } = require('./util');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Calcula el plan de cobros de una matrícula (sin tocar la base de datos).
 * - Si el curso tiene importe de matrícula, se cobra el día del alta.
 * - Las cuotas son mensuales desde el mes de inicio del curso, el día de cobro del curso.
 * - Si el alumno se incorpora tarde a un curso de varias cuotas, no se generan las de meses ya pasados.
 * - Una cuota cuyo día de cobro cae antes del alta vence el mismo día del alta.
 * - El descuento (%) se aplica a las cuotas, no al importe de matrícula.
 */
function planDeCuotas(curso, { fechaAlta, descuentoPct = 0 }) {
  const plan = [];
  if (curso.importe_matricula_cent > 0) {
    plan.push({
      concepto: `Matrícula · ${curso.nombre}`,
      importe_cent: curso.importe_matricula_cent,
      fecha_vencimiento: fechaAlta,
    });
  }
  if (curso.importe_cuota_cent <= 0 || curso.num_cuotas < 1) return plan;

  const importe = Math.round(curso.importe_cuota_cent * (100 - descuentoPct) / 100);
  const [ai, mi] = curso.fecha_inicio.split('-').map(Number);
  const mesAlta = fechaAlta.slice(0, 7);
  const n = curso.num_cuotas;

  for (let i = 0; i < n; i++) {
    let venc = fechaMes(ai, mi - 1 + i, curso.dia_cobro);
    if (n > 1 && venc.slice(0, 7) < mesAlta) continue; // incorporación tardía
    if (venc < fechaAlta) venc = fechaAlta;
    const [a, m] = fechaMes(ai, mi - 1 + i, 1).split('-').map(Number);
    plan.push({
      concepto: n === 1
        ? `Pago único · ${curso.nombre}`
        : `Cuota ${MESES[m - 1]} ${a} (${i + 1}/${n}) · ${curso.nombre}`,
      importe_cent: importe,
      fecha_vencimiento: venc,
    });
  }
  return plan;
}

function crearMatricula(db, academiaId, { alumnoId, cursoId, fechaAlta, descuentoPct, notas }) {
  return transaccion(db, () => {
    const alumno = db.prepare('SELECT id, activo FROM alumnos WHERE id = ? AND academia_id = ?')
      .get(alumnoId, academiaId);
    if (!alumno) throw new HttpError(404, 'Alumno no encontrado');
    if (!alumno.activo) throw new HttpError(409, 'El alumno está archivado');

    const curso = db.prepare('SELECT * FROM cursos WHERE id = ? AND academia_id = ?').get(cursoId, academiaId);
    if (!curso) throw new HttpError(404, 'Curso no encontrado');
    if (!curso.activo) throw new HttpError(409, 'El curso no admite matrículas (está archivado)');

    const duplicada = db.prepare(`SELECT 1 FROM matriculas
      WHERE alumno_id = ? AND curso_id = ? AND estado = 'activa'`).get(alumnoId, cursoId);
    if (duplicada) throw new HttpError(409, 'El alumno ya tiene una matrícula activa en este curso');

    if (curso.plazas) {
      const { ocupadas } = db.prepare(`SELECT COUNT(*) AS ocupadas FROM matriculas
        WHERE curso_id = ? AND estado = 'activa'`).get(cursoId);
      if (ocupadas >= curso.plazas) throw new HttpError(409, 'El curso no tiene plazas libres');
    }

    const { lastInsertRowid } = db.prepare(`INSERT INTO matriculas
      (academia_id, alumno_id, curso_id, fecha_alta, descuento_pct, notas) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(academiaId, alumnoId, cursoId, fechaAlta, descuentoPct, notas);
    const matriculaId = Number(lastInsertRowid);

    const ins = db.prepare(`INSERT INTO cuotas
      (academia_id, matricula_id, concepto, importe_cent, fecha_vencimiento) VALUES (?, ?, ?, ?, ?)`);
    for (const c of planDeCuotas(curso, { fechaAlta, descuentoPct })) {
      ins.run(academiaId, matriculaId, c.concepto, c.importe_cent, c.fecha_vencimiento);
    }
    return matriculaId;
  });
}

/** Da de baja: anula las cuotas pendientes sin pagos que vencen después de la fecha de baja. */
function bajaMatricula(db, academiaId, matriculaId, fechaBaja) {
  return transaccion(db, () => {
    const m = db.prepare('SELECT * FROM matriculas WHERE id = ? AND academia_id = ?').get(matriculaId, academiaId);
    if (!m) throw new HttpError(404, 'Matrícula no encontrada');
    if (m.estado !== 'activa') throw new HttpError(409, 'La matrícula no está activa');
    if (fechaBaja < m.fecha_alta) throw new HttpError(400, 'La fecha de baja es anterior al alta');

    db.prepare(`UPDATE matriculas SET estado = 'baja', fecha_baja = ? WHERE id = ?`).run(fechaBaja, matriculaId);
    const { changes } = db.prepare(`UPDATE cuotas SET estado = 'anulada'
      WHERE matricula_id = ? AND estado = 'pendiente' AND fecha_vencimiento > ?
        AND NOT EXISTS (SELECT 1 FROM pagos p WHERE p.cuota_id = cuotas.id AND p.anulado = 0)`)
      .run(matriculaId, fechaBaja);
    return { cuotasAnuladas: Number(changes) };
  });
}

function registrarPago(db, academiaId, usuarioId, { cuotaId, importeCent, fecha, metodo, referencia }) {
  return transaccion(db, () => {
    const c = db.prepare('SELECT * FROM v_cuotas WHERE id = ? AND academia_id = ?').get(cuotaId, academiaId);
    if (!c) throw new HttpError(404, 'Cuota no encontrada');
    if (c.estado !== 'pendiente') throw new HttpError(409, `La cuota está ${c.estado}`);
    const importe = importeCent ?? c.pendiente_cent;
    if (importe <= 0) throw new HttpError(400, 'El importe debe ser mayor que cero');
    if (importe > c.pendiente_cent) throw new HttpError(400, 'El importe supera lo pendiente de la cuota');

    db.prepare('UPDATE academias SET ultimo_recibo = ultimo_recibo + 1 WHERE id = ?').run(academiaId);
    const ac = db.prepare('SELECT serie_recibos, ultimo_recibo FROM academias WHERE id = ?').get(academiaId);
    const numero = `${ac.serie_recibos}-${fecha.slice(0, 4)}-${String(ac.ultimo_recibo).padStart(5, '0')}`;

    const { lastInsertRowid } = db.prepare(`INSERT INTO pagos
      (academia_id, cuota_id, numero_recibo, importe_cent, fecha, metodo, referencia, usuario_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(academiaId, cuotaId, numero, importe, fecha, metodo, referencia, usuarioId);

    if (importe === c.pendiente_cent) {
      db.prepare(`UPDATE cuotas SET estado = 'pagada' WHERE id = ?`).run(cuotaId);
    }
    return Number(lastInsertRowid);
  });
}

function anularPago(db, academiaId, pagoId) {
  return transaccion(db, () => {
    const p = db.prepare('SELECT * FROM pagos WHERE id = ? AND academia_id = ?').get(pagoId, academiaId);
    if (!p) throw new HttpError(404, 'Pago no encontrado');
    if (p.anulado) throw new HttpError(409, 'El pago ya estaba anulado');
    db.prepare('UPDATE pagos SET anulado = 1 WHERE id = ?').run(pagoId);
    db.prepare(`UPDATE cuotas SET estado = 'pendiente' WHERE id = ? AND estado = 'pagada'`).run(p.cuota_id);
  });
}

/** Cifras del panel de control. */
function resumen(db, academiaId) {
  const h = hoy();
  const mes = h.slice(0, 7);
  const en30 = new Date(Date.parse(h) + 30 * 864e5).toISOString().slice(0, 10);
  const uno = (sql, ...p) => db.prepare(sql).get(academiaId, ...p);

  const cobradoMes = uno(`SELECT COALESCE(SUM(importe_cent),0) AS v FROM pagos
    WHERE academia_id = ? AND anulado = 0 AND substr(fecha,1,7) = ?`, mes).v;
  const pendiente = uno(`SELECT COALESCE(SUM(pendiente_cent),0) AS v FROM v_cuotas
    WHERE academia_id = ? AND estado = 'pendiente'`).v;
  const vencido = uno(`SELECT COALESCE(SUM(pendiente_cent),0) AS v, COUNT(DISTINCT alumno_id) AS alumnos,
    COUNT(*) AS cuotas FROM v_cuotas WHERE academia_id = ? AND estado = 'pendiente' AND fecha_vencimiento < ?`, h);
  const previsto30 = uno(`SELECT COALESCE(SUM(pendiente_cent),0) AS v FROM v_cuotas
    WHERE academia_id = ? AND estado = 'pendiente' AND fecha_vencimiento BETWEEN ? AND ?`, h, en30).v;
  const matriculasActivas = uno(`SELECT COUNT(*) AS v FROM matriculas WHERE academia_id = ? AND estado = 'activa'`).v;
  const alumnosActivos = uno(`SELECT COUNT(DISTINCT alumno_id) AS v FROM matriculas
    WHERE academia_id = ? AND estado = 'activa'`).v;

  // Cobros de los últimos 12 meses (incluido el actual), rellenando meses sin cobros.
  const filas = db.prepare(`SELECT substr(fecha,1,7) AS mes, SUM(importe_cent) AS cobrado
    FROM pagos WHERE academia_id = ? AND anulado = 0 AND fecha >= ? GROUP BY 1`)
    .all(academiaId, fechaMes(Number(h.slice(0, 4)), Number(h.slice(5, 7)) - 12, 1));
  const porMes = new Map(filas.map((f) => [f.mes, f.cobrado]));
  const ingresosMensuales = [];
  for (let i = 11; i >= 0; i--) {
    const m = fechaMes(Number(h.slice(0, 4)), Number(h.slice(5, 7)) - 1 - i, 1).slice(0, 7);
    ingresosMensuales.push({ mes: m, cobrado_cent: porMes.get(m) || 0 });
  }

  const ocupacion = db.prepare(`SELECT c.id, c.nombre, c.plazas,
      (SELECT COUNT(*) FROM matriculas m WHERE m.curso_id = c.id AND m.estado = 'activa') AS matriculados
    FROM cursos c WHERE c.academia_id = ? AND c.activo = 1 ORDER BY c.fecha_inicio, c.nombre`).all(academiaId);

  const vencidas = db.prepare(`SELECT id, alumno_id, alumno, alumno_telefono, curso, concepto,
      fecha_vencimiento, pendiente_cent
    FROM v_cuotas WHERE academia_id = ? AND estado = 'pendiente' AND fecha_vencimiento < ?
    ORDER BY fecha_vencimiento LIMIT 8`).all(academiaId, h);

  const ultimosPagos = db.prepare(`SELECT p.id, p.numero_recibo, p.fecha, p.importe_cent, p.metodo,
      c.alumno, c.concepto
    FROM pagos p JOIN v_cuotas c ON c.id = p.cuota_id
    WHERE p.academia_id = ? AND p.anulado = 0 ORDER BY p.fecha DESC, p.id DESC LIMIT 8`).all(academiaId);

  return {
    hoy: h, cobrado_mes_cent: cobradoMes, pendiente_cent: pendiente,
    vencido_cent: vencido.v, alumnos_morosos: vencido.alumnos, cuotas_vencidas: vencido.cuotas,
    previsto_30d_cent: previsto30, matriculas_activas: matriculasActivas, alumnos_activos: alumnosActivos,
    ingresos_mensuales: ingresosMensuales, ocupacion, vencidas, ultimos_pagos: ultimosPagos,
  };
}

module.exports = { planDeCuotas, crearMatricula, bajaMatricula, registrarPago, anularPago, resumen, MESES };
