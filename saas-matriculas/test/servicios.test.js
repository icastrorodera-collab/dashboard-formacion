'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planDeCuotas } = require('../src/servicios');
const { aCentimos, dniValido, csv } = require('../src/util');

const curso = {
  nombre: 'Inglés B1', fecha_inicio: '2026-09-15', importe_matricula_cent: 4000,
  importe_cuota_cent: 6500, num_cuotas: 10, dia_cobro: 5,
};

test('plan completo: matrícula + 10 cuotas mensuales', () => {
  const plan = planDeCuotas(curso, { fechaAlta: '2026-09-01' });
  assert.equal(plan.length, 11);
  assert.deepEqual(plan[0], { concepto: 'Matrícula · Inglés B1', importe_cent: 4000, fecha_vencimiento: '2026-09-01' });
  assert.equal(plan[1].fecha_vencimiento, '2026-09-05');
  assert.equal(plan[10].fecha_vencimiento, '2027-06-05');
  assert.match(plan[4].concepto, /^Cuota diciembre 2026 \(4\/10\)/);
});

test('cuota cuyo día de cobro ya pasó vence el día del alta', () => {
  const plan = planDeCuotas(curso, { fechaAlta: '2026-09-10' });
  assert.equal(plan[1].fecha_vencimiento, '2026-09-10');
  assert.equal(plan[2].fecha_vencimiento, '2026-10-05');
});

test('incorporación tardía: no genera cuotas de meses anteriores', () => {
  const plan = planDeCuotas(curso, { fechaAlta: '2026-11-20' });
  assert.equal(plan.length, 1 + 8); // matrícula + nov..jun
  assert.equal(plan[1].fecha_vencimiento, '2026-11-20');
  assert.match(plan[1].concepto, /noviembre 2026 \(3\/10\)/);
});

test('descuento sobre cuotas, no sobre matrícula', () => {
  const plan = planDeCuotas(curso, { fechaAlta: '2026-09-01', descuentoPct: 10 });
  assert.equal(plan[0].importe_cent, 4000);
  assert.equal(plan[1].importe_cent, 5850);
});

test('pago único aunque el alta sea posterior al inicio', () => {
  const plan = planDeCuotas({ ...curso, importe_matricula_cent: 0, num_cuotas: 1 }, { fechaAlta: '2026-12-01' });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].fecha_vencimiento, '2026-12-01');
  assert.match(plan[0].concepto, /^Pago único/);
});

test('aCentimos admite formato español', () => {
  assert.equal(aCentimos('80,50'), 8050);
  assert.equal(aCentimos('1.200,00 €'), 120000);
  assert.equal(aCentimos('65'), 6500);
  assert.equal(aCentimos(19.99), 1999);
  assert.throws(() => aCentimos('abc'));
});

test('validación de DNI y NIE', () => {
  assert.ok(dniValido('12345678Z'));
  assert.ok(dniValido('X1234567L'));
  assert.ok(!dniValido('12345678A'));
});

test('CSV neutraliza fórmulas y escapa separadores', () => {
  const out = csv([{ a: '=HYPERLINK("x")', b: 'uno; dos' }], [
    { titulo: 'A', valor: (f) => f.a }, { titulo: 'B', valor: (f) => f.b }]);
  assert.match(out, /"'=HYPERLINK\(""x""\)"/);
  assert.match(out, /"uno; dos"/);
});
