'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearServidor } = require('../src/server');
const { abrir } = require('../src/db');
const { hoy } = require('../src/util');

let servidor;
let base;

test.before(async () => {
  servidor = crearServidor({ db: abrir(':memory:') });
  await new Promise((r) => servidor.listen(0, r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
test.after(() => servidor.close());

/** Cliente con su propia cookie de sesión. */
function cliente() {
  let cookie = '';
  return async (metodo, ruta, datos) => {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(datos !== undefined ? { 'Content-Type': 'application/json' } : {}), cookie },
      body: datos !== undefined ? JSON.stringify(datos) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') || '';
    return { status: r.status, body: tipo.includes('json') ? await r.json() : await r.text() };
  };
}

const h = hoy();
const mesAnterior = new Date(Date.parse(h.slice(0, 7) + '-01') - 40 * 864e5).toISOString().slice(0, 7);

test('flujo completo: registro, curso, alumno, matrícula, cobro, baja', async () => {
  const c = cliente();
  assert.equal((await c('GET', '/api/me')).status, 401);
  const reg = await c('POST', '/api/registro', { academia: 'Academia Test', nombre: 'Ana', email: 'ana@test.es', password: 'secreta123' });
  assert.equal(reg.status, 201);
  assert.equal((await c('GET', '/api/me')).body.usuario.rol, 'admin');

  const curso = await c('POST', '/api/cursos', {
    nombre: 'Francés A2', fecha_inicio: `${mesAnterior}-01`, plazas: 1,
    importe_matricula: '30', importe_cuota: '50,00', num_cuotas: 4, dia_cobro: 5,
  });
  assert.equal(curso.status, 201);

  const alumno = await c('POST', '/api/alumnos', { nombre: 'Luis', apellidos: 'Pérez', dni: '12345678Z' });
  assert.equal(alumno.status, 201);
  assert.equal((await c('POST', '/api/alumnos', { nombre: 'X', dni: '12345678A' })).status, 400);

  const alta = `${mesAnterior}-01`;
  const mat = await c('POST', '/api/matriculas', { alumno_id: alumno.body.id, curso_id: curso.body.id, fecha_alta: alta });
  assert.equal(mat.status, 201);

  // Sin plazas y sin duplicados
  const otro = await c('POST', '/api/alumnos', { nombre: 'Eva' });
  assert.equal((await c('POST', '/api/matriculas', { alumno_id: otro.body.id, curso_id: curso.body.id })).status, 409);
  assert.equal((await c('POST', '/api/matriculas', { alumno_id: alumno.body.id, curso_id: curso.body.id })).status, 409);

  const ficha = await c('GET', `/api/alumnos/${alumno.body.id}`);
  assert.equal(ficha.body.cuotas.length, 5);
  const [matricula, primera] = ficha.body.cuotas;
  assert.equal(matricula.importe_cent, 3000);

  // Pago parcial y luego el resto
  const p1 = await c('POST', '/api/pagos', { cuota_id: primera.id, importe: '20', metodo: 'bizum' });
  assert.equal(p1.status, 201);
  assert.equal((await c('POST', '/api/pagos', { cuota_id: primera.id, importe: '40', metodo: 'bizum' })).status, 400);
  const p2 = await c('POST', '/api/pagos', { cuota_id: primera.id, metodo: 'efectivo' });
  assert.equal(p2.status, 201);
  let cuota = (await c('GET', `/api/cuotas/${primera.id}`)).body;
  assert.equal(cuota.estado, 'pagada');
  assert.equal(cuota.pagado_cent, 5000);

  const recibo = await c('GET', `/api/pagos/${p2.body.id}`);
  assert.match(recibo.body.pago.numero_recibo, new RegExp(`^R-${h.slice(0, 4)}-00002$`));

  // Anular un pago reabre la cuota
  assert.equal((await c('POST', `/api/pagos/${p2.body.id}/anular`, {})).status, 200);
  cuota = (await c('GET', `/api/cuotas/${primera.id}`)).body;
  assert.equal(cuota.estado, 'pendiente');
  assert.equal(cuota.pendiente_cent, 3000);

  // Panel
  const panel = (await c('GET', '/api/dashboard')).body;
  assert.equal(panel.matriculas_activas, 1);
  assert.equal(panel.cobrado_mes_cent, 2000);
  assert.ok(panel.vencido_cent >= 3000 + 3000);
  assert.equal(panel.ingresos_mensuales.length, 12);

  // Baja: anula las cuotas futuras sin pagos
  const baja = await c('POST', `/api/matriculas/${mat.body.id}/baja`, { fecha_baja: h });
  assert.equal(baja.status, 200);
  assert.ok(baja.body.cuotasAnuladas >= 1);
  const tras = (await c('GET', `/api/alumnos/${alumno.body.id}`)).body;
  assert.ok(tras.cuotas.filter((x) => x.fecha_vencimiento > h).every((x) => x.estado === 'anulada'));

  // Exportación CSV
  const exp = await c('GET', '/api/export/pagos.csv');
  assert.equal(exp.status, 200);
  assert.match(exp.body, /Recibo;Fecha;Alumno/);
});

test('aislamiento entre academias y permisos por rol', async () => {
  const a = cliente();
  const b = cliente();
  await a('POST', '/api/registro', { academia: 'A', nombre: 'A', email: 'a@a.es', password: '12345678' });
  await b('POST', '/api/registro', { academia: 'B', nombre: 'B', email: 'b@b.es', password: '12345678' });
  const alumno = await a('POST', '/api/alumnos', { nombre: 'Privado' });
  assert.equal((await b('GET', `/api/alumnos/${alumno.body.id}`)).status, 404);
  assert.equal((await b('PUT', `/api/alumnos/${alumno.body.id}`, { nombre: 'Hack' })).status, 404);
  assert.equal((await b('GET', '/api/alumnos')).body.length, 0);

  // Usuario de secretaría no puede crear cursos ni anular pagos
  assert.equal((await a('POST', '/api/usuarios', { nombre: 'Sec', email: 'sec@a.es', password: '12345678', rol: 'secretaria' })).status, 201);
  const s = cliente();
  assert.equal((await s('POST', '/api/login', { email: 'sec@a.es', password: '12345678' })).status, 200);
  assert.equal((await s('POST', '/api/cursos', { nombre: 'X', fecha_inicio: h })).status, 403);
  assert.equal((await s('GET', '/api/alumnos')).body.length, 1);
});

test('login incorrecto, CSRF y cabeceras de seguridad', async () => {
  const c = cliente();
  assert.equal((await c('POST', '/api/login', { email: 'nadie@x.es', password: 'mal' })).status, 401);

  const r = await fetch(base + '/api/login', { method: 'POST', body: 'email=x', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.status, 415);
  const r2 = await fetch(base + '/api/login', {
    method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', Origin: 'https://malicioso.example' },
  });
  assert.equal(r2.status, 403);

  const index = await fetch(base + '/');
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(base + '/..%2fpackage.json')).status, 403);
});
