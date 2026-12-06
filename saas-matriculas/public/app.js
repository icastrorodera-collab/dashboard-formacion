'use strict';
/* Aula · Gestión de matrículas y pagos — aplicación de una sola página sin dependencias. */

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
class Raw { constructor(s) { this.s = s; } }
const raw = (s) => new Raw(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : esc(v));
/** Plantilla HTML que escapa todo lo interpolado salvo lo marcado con raw() u otras plantillas. */
function html(partes, ...valores) {
  let out = partes[0];
  valores.forEach((v, i) => { out += val(v) + partes[i + 1]; });
  return raw(out);
}

const fmtEur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const eur = (c) => fmtEur.format((c || 0) / 100);
const eurInput = (c) => ((c || 0) / 100).toFixed(2).replace('.', ',');
const fecha = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—');
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const METODOS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', bizum: 'Bizum', domiciliacion: 'Domiciliación' };
const hoyLocal = () => new Date().toLocaleDateString('sv-SE');
const hoy = () => estado.hoy || hoyLocal();
const esAdmin = () => estado.usuario?.rol === 'admin';
/** En la demo del navegador (window.AULA_DEMO) la ruta se guarda en memoria, sin tocar la URL. */
const DEMO = window.AULA_DEMO || null;
let rutaDemo = '#/panel';
const rutaActual = () => (DEMO ? rutaDemo : location.hash) || '#/panel';
function navegar(destino) {
  if (DEMO) {
    rutaDemo = destino || '#/panel';
    if (document.getElementById('modal').open) cerrarModal();
    window.scrollTo(0, 0);
    return render();
  }
  if (location.hash === destino) return render();
  location.hash = destino; // hashchange vuelve a pintar
}

function estadoCuota(c) {
  if (c.estado === 'pendiente' && c.fecha_vencimiento < hoy()) return 'vencida';
  return c.estado;
}
const chip = (e, texto) => html`<span class="chip ${e}">${texto || e}</span>`;

async function api(ruta, { metodo = 'GET', datos } = {}) {
  const opciones = { method: metodo, credentials: 'same-origin', headers: {} };
  if (metodo !== 'GET') {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(datos || {});
  }
  const r = await fetch(ruta, opciones);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !['/api/login', '/api/registro'].includes(ruta)) {
    estado.usuario = null;
    render();
    throw new Error(j.error || 'Sesión caducada');
  }
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

let temporizadorAviso;
function aviso(texto, error = false) {
  const el = document.getElementById('aviso');
  el.textContent = texto;
  el.className = error ? 'error' : '';
  el.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { el.hidden = true; }, error ? 6000 : 3500);
}

// ---------------------------------------------------------------------------
// Estado, enrutado y renderizado
// ---------------------------------------------------------------------------
const estado = {
  usuario: undefined, academia: null, hoy: null, modoAcceso: 'login',
  filtros: {
    alumnos: { q: '', archivados: false },
    cursos: { archivados: false },
    matriculas: { estado: 'activa' },
    cobros: { estado: 'vencida', q: '', curso_id: '', hasta: '' },
    pagos: { desde: '', hasta: '' },
  },
};
let enfocar = null;

const MENU = [
  ['#/panel', 'Panel'], ['#/alumnos', 'Alumnos'], ['#/cursos', 'Cursos'], ['#/matriculas', 'Matrículas'],
  ['#/cobros', 'Cobros pendientes'], ['#/pagos', 'Pagos recibidos'], ['#/ajustes', 'Ajustes'],
];

const RUTAS = [
  [/^#\/panel$/, () => vistaPanel()],
  [/^#\/alumnos$/, () => vistaAlumnos()],
  [/^#\/alumnos\/(\d+)$/, (id) => vistaAlumno(id)],
  [/^#\/cursos$/, () => vistaCursos()],
  [/^#\/cursos\/(\d+)$/, (id) => vistaCurso(id)],
  [/^#\/matriculas$/, () => vistaMatriculas()],
  [/^#\/cobros$/, () => vistaCobros()],
  [/^#\/pagos$/, () => vistaPagos()],
  [/^#\/recibo\/(\d+)$/, (id) => vistaRecibo(id)],
  [/^#\/ajustes$/, () => vistaAjustes()],
];

let renderId = 0;
async function render() {
  const app = document.getElementById('app');
  const id = ++renderId;
  if (estado.usuario === undefined) {
    try {
      const me = await api('/api/me');
      Object.assign(estado, { usuario: me.usuario, academia: me.academia, hoy: me.hoy });
    } catch { estado.usuario = null; }
  }
  if (!estado.usuario) { app.innerHTML = vistaAcceso().s; return; }

  const hash = rutaActual();
  let contenido;
  try {
    const r = RUTAS.find(([re]) => re.test(hash));
    contenido = r ? await r[1](...hash.match(r[0]).slice(1).map(Number)) : html`<p>Página no encontrada.</p>`;
  } catch (e) {
    if (!estado.usuario) return;
    contenido = html`<div class="carta"><p class="error-form">${e.message}</p></div>`;
  }
  if (id !== renderId) return; // llegó otra navegación mientras cargaba
  app.innerHTML = layout(hash, contenido).s;
  if (enfocar) {
    const el = app.querySelector(`[data-filtro="${enfocar}"]`);
    if (el) { el.focus(); if (el.setSelectionRange && el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); }
    enfocar = null;
  }
}

function layout(hash, contenido) {
  const seccion = '#/' + hash.split('/')[1];
  const activo = { '#/recibo': '#/pagos' }[seccion] || seccion;
  return html`<div class="shell">
    <nav class="lateral" aria-label="Menú principal">
      <div class="logo"><img src="/favicon.svg" alt=""> Aula</div>
      <div class="academia-nombre">${estado.academia?.nombre}</div>
      ${MENU.map(([href, t]) => html`<a href="${href}" class="${href === activo ? 'activo' : ''}">${t}</a>`)}
      <div class="pie">${estado.usuario.nombre}<br><span class="peque">${estado.usuario.rol === 'admin' ? 'Administración' : 'Secretaría'}</span><br>
        <button class="enlace" data-accion="salir">Cerrar sesión</button></div>
    </nav>
    <main>${DEMO ? html`<div class="demo-aviso no-imprimir">Demo con datos ficticios. Lo que cambies se guarda solo en este navegador.
      <button class="mini" data-accion="demo-reiniciar">Restablecer datos</button></div>` : ''}${contenido}</main>
  </div>`;
}

// ---------------------------------------------------------------------------
// Acceso
// ---------------------------------------------------------------------------
function vistaAcceso() {
  const registro = estado.modoAcceso === 'registro';
  return html`<div class="acceso">
    <section class="acceso-marca">
      <h1>Matrículas y pagos de tu academia, en un solo sitio</h1>
      <ul>
        <li>Fichas de alumnos y cursos con control de plazas</li>
        <li>Plan de cuotas automático al matricular</li>
        <li>Cobros, recibos numerados y control de impagos</li>
        <li>Panel con ingresos y previsión de cobro</li>
      </ul>
    </section>
    <section class="acceso-form">
      <form data-form="${registro ? 'registro' : 'login'}">
        <div><img src="/favicon.svg" alt="" width="40" height="40"></div>
        <h1>${registro ? 'Crea la cuenta de tu academia' : 'Inicia sesión'}</h1>
        ${DEMO && !registro ? html`<p class="demo-aviso">Demo: <strong>demo@academia.test</strong> o <strong>secretaria@academia.test</strong>, contraseña <strong>demo1234</strong></p>` : ''}
        <div class="error-form oculto"></div>
        ${registro ? html`
          <label>Nombre de la academia<input name="academia" required maxlength="200" autocomplete="organization"></label>
          <label>Tu nombre<input name="nombre" required maxlength="200" autocomplete="name"></label>` : ''}
        <label>Email<input name="email" type="email" required autocomplete="email"></label>
        <label>Contraseña<input name="password" type="password" required minlength="${registro ? 8 : 1}"
          autocomplete="${registro ? 'new-password' : 'current-password'}">
          ${registro ? html`<div class="ayuda">Mínimo 8 caracteres.</div>` : ''}</label>
        <button class="primario" type="submit">${registro ? 'Crear cuenta' : 'Entrar'}</button>
        <div class="cambiar">${registro ? '¿Ya tienes cuenta? ' : '¿Primera vez? '}
          <button type="button" data-accion="modo-acceso">${registro ? 'Inicia sesión' : 'Registra tu academia'}</button></div>
      </form>
    </section>
  </div>`;
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
async function vistaPanel() {
  const d = await api('/api/dashboard');
  estado.hoy = d.hoy;
  return html`
    <div class="cabecera"><h1>Panel</h1>
      <div class="acciones">
        <button data-accion="nuevo-alumno">+ Alumno</button>
        <button class="primario" data-accion="nueva-matricula">+ Matrícula</button>
      </div></div>
    <div class="kpis">
      ${kpi('Cobrado este mes', eur(d.cobrado_mes_cent))}
      ${kpi('Previsto próximos 30 días', eur(d.previsto_30d_cent))}
      ${kpi('Pendiente total', eur(d.pendiente_cent))}
      ${kpi('Vencido sin cobrar', eur(d.vencido_cent), `${d.cuotas_vencidas} cuotas · ${d.alumnos_morosos} alumnos`, d.vencido_cent > 0)}
      ${kpi('Matrículas activas', d.matriculas_activas, `${d.alumnos_activos} alumnos`)}
    </div>
    <div class="rejilla-2">
      <section class="carta"><h2>Cobros de los últimos 12 meses</h2>${grafico(d.ingresos_mensuales)}</section>
      <section class="carta"><h2>Ocupación de cursos</h2>
        ${d.ocupacion.length ? html`<div class="ocupacion">${d.ocupacion.map((c) => html`
          <div class="fila"><a href="#/cursos/${c.id}">${c.nombre}</a>
            <span class="suave">${c.matriculados}${c.plazas ? ` / ${c.plazas}` : ''}</span>
            ${c.plazas ? html`<meter min="0" max="${c.plazas}" low="${c.plazas * 0.5}" high="${c.plazas * 0.9}"
              optimum="${c.plazas * 0.8}" value="${c.matriculados}"></meter>` : ''}</div>`)}</div>`
          : html`<p class="suave">Aún no hay cursos. <a href="#/cursos">Crea el primero</a>.</p>`}
      </section>
    </div>
    <div class="rejilla-2">
      <section class="carta"><h2>Cuotas vencidas más antiguas</h2>
        ${d.vencidas.length ? tabla(['Alumno', 'Concepto', 'Venció', 'Pendiente', ''], d.vencidas.map((c) => html`
          <tr><td><a href="#/alumnos/${c.alumno_id}">${c.alumno}</a></td><td class="peque">${c.concepto}</td>
          <td>${fecha(c.fecha_vencimiento)}</td><td class="num">${eur(c.pendiente_cent)}</td>
          <td><button class="mini primario" data-accion="cobrar" data-id="${c.id}">Cobrar</button></td></tr>`))
          : html`<p class="suave">No hay cuotas vencidas. 🎉</p>`}
        ${d.cuotas_vencidas > d.vencidas.length ? html`<p><a href="#/cobros">Ver las ${d.cuotas_vencidas} cuotas vencidas →</a></p>` : ''}
      </section>
      <section class="carta"><h2>Últimos pagos</h2>
        ${d.ultimos_pagos.length ? tabla(['Fecha', 'Alumno', 'Importe', ''], d.ultimos_pagos.map((p) => html`
          <tr><td>${fecha(p.fecha)}</td><td>${p.alumno}<div class="peque suave">${METODOS[p.metodo]}</div></td>
          <td class="num">${eur(p.importe_cent)}</td><td><a href="#/recibo/${p.id}">Recibo</a></td></tr>`))
          : html`<p class="suave">Todavía no se ha registrado ningún pago.</p>`}
      </section>
    </div>`;
}

function enlaceCsv(url, texto) {
  return DEMO ? html`<button data-accion="exportar" data-url="${url}">${texto}</button>` : html`<a class="boton" href="${url}">${texto}</a>`;
}

function kpi(etiqueta, valor, detalle, alerta) {
  return html`<div class="kpi ${alerta ? 'alerta' : ''}"><div class="etiqueta">${etiqueta}</div>
    <div class="valor">${valor}</div>${detalle ? html`<div class="detalle">${detalle}</div>` : ''}</div>`;
}

function grafico(datos) {
  const W = 600, H = 220, base = 190, alto = 160, ancho = W / datos.length;
  const max = Math.max(...datos.map((d) => d.cobrado_cent), 1);
  const mesActual = hoy().slice(0, 7);
  const lineas = [0.5, 1].map((f) => html`<line class="rejilla" x1="0" x2="${W}" y1="${base - alto * f}" y2="${base - alto * f}"/>
    <text x="2" y="${base - alto * f - 4}">${eur(max * f).replace(/,\d\d/, '')}</text>`);
  const barras = datos.map((d, i) => {
    const h = Math.round((d.cobrado_cent / max) * alto);
    const [a, m] = d.mes.split('-');
    return html`<g><rect class="barra ${d.mes === mesActual ? 'actual' : ''}" x="${i * ancho + 8}" y="${base - h}"
      width="${ancho - 16}" height="${h}" rx="3"><title>${MESES[m - 1]} ${a}: ${eur(d.cobrado_cent)}</title></rect>
      <text x="${i * ancho + ancho / 2}" y="${base + 16}" text-anchor="middle">${MESES[m - 1]}</text></g>`;
  });
  return html`<div class="grafico"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cobros mensuales">
    ${lineas}<line class="rejilla" x1="0" x2="${W}" y1="${base}" y2="${base}"/>${barras}</svg></div>`;
}

function tabla(cabeceras, filas, pie) {
  if (!filas.length) return html`<div class="vacio">No hay resultados.</div>`;
  return html`<div class="tabla-envoltorio"><table>
    <thead><tr>${cabeceras.map((c) => html`<th class="${/importe|pendiente|pagado|total|vencido/i.test(c) ? 'num' : ''}">${c}</th>`)}</tr></thead>
    <tbody>${filas}</tbody>${pie ? html`<tfoot>${pie}</tfoot>` : ''}</table></div>`;
}

// ---------------------------------------------------------------------------
// Alumnos
// ---------------------------------------------------------------------------
async function vistaAlumnos() {
  const f = estado.filtros.alumnos;
  const lista = await api(`/api/alumnos?q=${encodeURIComponent(f.q)}&archivados=${f.archivados ? 1 : 0}`);
  return html`
    <div class="cabecera"><h1>Alumnos</h1>
      <div class="acciones"><button class="primario" data-accion="nuevo-alumno">+ Nuevo alumno</button></div></div>
    <div class="carta">
      <div class="filtros">
        <label>Buscar<input type="search" data-filtro="alumnos.q" value="${f.q}" placeholder="Nombre, DNI, email o teléfono"></label>
        <label class="casilla"><input type="checkbox" data-filtro="alumnos.archivados" ${f.archivados ? raw('checked') : ''}> Ver archivados</label>
      </div>
      ${tabla(['Alumno', 'DNI/NIE', 'Teléfono', 'Email', 'Matrículas', 'Vencido'], lista.map((a) => html`
        <tr class="clic" data-ir="#/alumnos/${a.id}"><td><strong>${a.apellidos ? `${a.apellidos}, ` : ''}${a.nombre}</strong></td>
        <td>${a.dni || '—'}</td><td>${a.telefono || '—'}</td><td>${a.email || '—'}</td>
        <td>${a.matriculas_activas}</td>
        <td class="num">${a.vencido_cent ? chip('vencida', eur(a.vencido_cent)) : '—'}</td></tr>`))}
      <p class="peque suave">${lista.length} alumno(s)</p>
    </div>`;
}

async function vistaAlumno(id) {
  const d = await api(`/api/alumnos/${id}`);
  estado.hoy = d.hoy;
  const a = d.alumno;
  const pendiente = d.cuotas.filter((c) => c.estado === 'pendiente').reduce((s, c) => s + c.pendiente_cent, 0);
  const vencido = d.cuotas.filter((c) => estadoCuota(c) === 'vencida').reduce((s, c) => s + c.pendiente_cent, 0);
  const pagado = d.pagos.filter((p) => !p.anulado).reduce((s, p) => s + p.importe_cent, 0);
  return html`
    <div class="cabecera"><div><a href="#/alumnos" class="peque">← Alumnos</a>
      <h1>${a.nombre} ${a.apellidos} ${a.activo ? '' : chip('anulada', 'archivado')}</h1></div>
      <div class="acciones">
        <button data-accion="editar-alumno" data-id="${a.id}">Editar ficha</button>
        <button data-accion="archivar-alumno" data-id="${a.id}" data-archivar="${a.activo ? 1 : 0}">${a.activo ? 'Archivar' : 'Recuperar'}</button>
        ${a.activo ? html`<button class="primario" data-accion="nueva-matricula" data-alumno="${a.id}">+ Matricular</button>` : ''}
      </div></div>
    <div class="kpis">
      ${kpi('Pagado', eur(pagado))}${kpi('Pendiente', eur(pendiente))}${kpi('Vencido', eur(vencido), null, vencido > 0)}
    </div>
    <section class="carta"><h2>Ficha</h2><div class="ficha">
      ${[['DNI/NIE', a.dni], ['Teléfono', a.telefono], ['Email', a.email], ['Nacimiento', a.fecha_nacimiento && fecha(a.fecha_nacimiento)],
        ['Dirección', a.direccion], ['Tutor/a', a.tutor_nombre], ['Tel. tutor/a', a.tutor_telefono], ['IBAN', a.iban]]
        .map(([k, v]) => html`<div><span>${k}</span>${v || '—'}</div>`)}
      </div>${a.notas ? html`<p class="peque"><strong>Notas:</strong> ${a.notas}</p>` : ''}</section>
    <section class="carta"><h2>Matrículas</h2>
      ${tabla(['Curso', 'Alta', 'Baja', 'Dto.', 'Estado', ''], d.matriculas.map((m) => html`
        <tr><td><a href="#/cursos/${m.curso_id}">${m.curso}</a></td><td>${fecha(m.fecha_alta)}</td><td>${fecha(m.fecha_baja)}</td>
        <td>${m.descuento_pct ? `${m.descuento_pct} %` : '—'}</td><td>${chip(m.estado)}</td>
        <td><div class="acciones">${m.estado === 'activa' ? html`
          <button class="mini" data-accion="nuevo-cargo" data-id="${m.id}">+ Cargo</button>
          <button class="mini" data-accion="finalizar-matricula" data-id="${m.id}">Finalizar</button>
          <button class="mini peligro" data-accion="baja-matricula" data-id="${m.id}">Dar de baja</button>` : ''}</div></td></tr>`))}
    </section>
    <section class="carta"><h2>Cuotas</h2>${tablaCuotas(d.cuotas, { conAlumno: false })}</section>
    <section class="carta"><h2>Pagos</h2>${tablaPagos(d.pagos, { conAlumno: false })}</section>`;
}

function tablaCuotas(cuotas, { conAlumno = true } = {}) {
  const total = cuotas.filter((c) => c.estado === 'pendiente').reduce((s, c) => s + c.pendiente_cent, 0);
  return tabla(
    [...(conAlumno ? ['Alumno', 'Curso'] : []), 'Concepto', 'Vencimiento', 'Importe', 'Pagado', 'Pendiente', 'Estado', ''],
    cuotas.map((c) => {
      const e = estadoCuota(c);
      return html`<tr>
        ${conAlumno ? html`<td><a href="#/alumnos/${c.alumno_id}">${c.alumno}</a></td><td class="peque">${c.curso}</td>` : ''}
        <td class="${c.estado === 'anulada' ? 'tachado' : ''}">${c.concepto}</td><td>${fecha(c.fecha_vencimiento)}</td>
        <td class="num">${eur(c.importe_cent)}</td><td class="num">${c.pagado_cent ? eur(c.pagado_cent) : '—'}</td>
        <td class="num">${c.estado === 'pendiente' ? eur(c.pendiente_cent) : '—'}</td><td>${chip(e)}</td>
        <td><div class="acciones">${c.estado === 'pendiente' ? html`
          <button class="mini primario" data-accion="cobrar" data-id="${c.id}">Cobrar</button>
          <button class="mini" data-accion="editar-cuota" data-id="${c.id}" data-concepto="${c.concepto}"
            data-importe="${eurInput(c.importe_cent)}" data-vencimiento="${c.fecha_vencimiento}">Editar</button>
          ${e === 'vencida' && c.alumno_email ? html`<a class="boton mini" href="${mailto(c)}" title="Email a ${c.alumno_email}">Recordar</a>` : ''}
          ${esAdmin() && !c.pagado_cent ? html`<button class="mini peligro" data-accion="anular-cuota" data-id="${c.id}">Anular</button>` : ''}` : ''}
        </div></td></tr>`;
    }),
    total ? html`<tr><td colspan="${conAlumno ? 6 : 4}">Total pendiente</td><td class="num">${eur(total)}</td><td colspan="2"></td></tr>` : null,
  );
}

function mailto(c) {
  const asunto = `Recordatorio de pago · ${estado.academia?.nombre || ''}`;
  const cuerpo = `Hola:\n\nTe recordamos que está pendiente el pago de «${c.concepto}» por importe de ${eur(c.pendiente_cent)}, `
    + `con vencimiento el ${fecha(c.fecha_vencimiento)}.\n\nSi ya lo has abonado, por favor ignora este mensaje.\n\n`
    + `Un saludo,\n${estado.academia?.nombre || ''}`;
  return `mailto:${encodeURIComponent(c.alumno_email)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
}

function tablaPagos(pagos, { conAlumno = true } = {}) {
  const total = pagos.filter((p) => !p.anulado).reduce((s, p) => s + p.importe_cent, 0);
  return tabla(
    ['Recibo', 'Fecha', ...(conAlumno ? ['Alumno'] : []), 'Concepto', 'Método', 'Importe', ''],
    pagos.map((p) => html`<tr class="${p.anulado ? 'tachado' : ''}">
      <td>${p.numero_recibo} ${p.anulado ? chip('anulado') : ''}</td><td>${fecha(p.fecha)}</td>
      ${conAlumno ? html`<td><a href="#/alumnos/${p.alumno_id}">${p.alumno}</a></td>` : ''}
      <td class="peque">${p.concepto}${p.referencia ? html`<div class="suave">Ref.: ${p.referencia}</div>` : ''}</td>
      <td>${METODOS[p.metodo]}</td><td class="num">${eur(p.importe_cent)}</td>
      <td><div class="acciones"><a class="boton mini" href="#/recibo/${p.id}">Recibo</a>
        ${esAdmin() && !p.anulado ? html`<button class="mini peligro" data-accion="anular-pago" data-id="${p.id}">Anular</button>` : ''}</div></td></tr>`),
    total ? html`<tr><td colspan="${conAlumno ? 5 : 4}">Total cobrado</td><td class="num">${eur(total)}</td><td></td></tr>` : null,
  );
}

function formAlumno(a = {}) {
  return modal(a.id ? 'Editar alumno' : 'Nuevo alumno', 'alumno', html`<div class="campos">
    <label>Nombre *<input name="nombre" required maxlength="100" value="${a.nombre || ''}"></label>
    <label>Apellidos<input name="apellidos" maxlength="150" value="${a.apellidos || ''}"></label>
    <label>DNI/NIE<input name="dni" maxlength="20" value="${a.dni || ''}"></label>
    <label>Fecha de nacimiento<input name="fecha_nacimiento" type="date" value="${a.fecha_nacimiento || ''}"></label>
    <label>Teléfono<input name="telefono" type="tel" maxlength="30" value="${a.telefono || ''}"></label>
    <label>Email<input name="email" type="email" maxlength="200" value="${a.email || ''}"></label>
    <label class="ancho">Dirección<input name="direccion" maxlength="300" value="${a.direccion || ''}"></label>
    <label>Tutor/a legal<input name="tutor_nombre" maxlength="150" value="${a.tutor_nombre || ''}">
      <div class="ayuda">Para alumnado menor de edad.</div></label>
    <label>Teléfono del tutor/a<input name="tutor_telefono" type="tel" maxlength="30" value="${a.tutor_telefono || ''}"></label>
    <label class="ancho">IBAN (domiciliación)<input name="iban" maxlength="34" value="${a.iban || ''}"></label>
    <label class="ancho">Notas<textarea name="notas" maxlength="2000">${a.notas || ''}</textarea></label>
  </div>`, { id: a.id });
}

// ---------------------------------------------------------------------------
// Cursos
// ---------------------------------------------------------------------------
async function vistaCursos() {
  const f = estado.filtros.cursos;
  const lista = await api(`/api/cursos?archivados=${f.archivados ? 1 : 0}`);
  return html`
    <div class="cabecera"><h1>Cursos</h1>
      <div class="acciones">${esAdmin() ? html`<button class="primario" data-accion="nuevo-curso">+ Nuevo curso</button>` : ''}</div></div>
    <div class="carta">
      <div class="filtros"><label class="casilla"><input type="checkbox" data-filtro="cursos.archivados" ${f.archivados ? raw('checked') : ''}> Ver archivados</label></div>
      ${tabla(['Curso', 'Inicio', 'Fin', 'Alumnos', 'Matrícula', 'Cuotas'], lista.map((c) => html`
        <tr class="clic" data-ir="#/cursos/${c.id}"><td><strong>${c.nombre}</strong></td><td>${fecha(c.fecha_inicio)}</td><td>${fecha(c.fecha_fin)}</td>
        <td>${c.matriculados}${c.plazas ? ` / ${c.plazas}` : ''} ${c.plazas && c.matriculados >= c.plazas ? chip('vencida', 'completo') : ''}</td>
        <td class="num">${eur(c.importe_matricula_cent)}</td>
        <td class="num">${c.num_cuotas} × ${eur(c.importe_cuota_cent)}<div class="peque suave">día ${c.dia_cobro} de cada mes</div></td></tr>`))}
    </div>`;
}

async function vistaCurso(id) {
  const { curso: c, alumnos } = await api(`/api/cursos/${id}`);
  const activos = alumnos.filter((a) => a.estado === 'activa').length;
  return html`
    <div class="cabecera"><div><a href="#/cursos" class="peque">← Cursos</a>
      <h1>${c.nombre} ${c.activo ? '' : chip('anulada', 'archivado')}</h1></div>
      <div class="acciones">
        ${esAdmin() ? html`<button data-accion="editar-curso" data-id="${c.id}">Editar</button>
          <button data-accion="archivar-curso" data-id="${c.id}" data-archivar="${c.activo ? 1 : 0}">${c.activo ? 'Archivar' : 'Recuperar'}</button>` : ''}
        ${c.activo ? html`<button class="primario" data-accion="nueva-matricula" data-curso="${c.id}">+ Matricular alumno</button>` : ''}
      </div></div>
    <section class="carta"><div class="ficha">
      <div><span>Fechas</span>${fecha(c.fecha_inicio)} – ${fecha(c.fecha_fin)}</div>
      <div><span>Plazas</span>${activos}${c.plazas ? ` / ${c.plazas}` : ' (sin límite)'}</div>
      <div><span>Matrícula</span>${eur(c.importe_matricula_cent)}</div>
      <div><span>Cuotas</span>${c.num_cuotas} × ${eur(c.importe_cuota_cent)} (día ${c.dia_cobro})</div>
      <div><span>Importe total por alumno</span>${eur(c.importe_matricula_cent + c.num_cuotas * c.importe_cuota_cent)}</div>
    </div>${c.descripcion ? html`<p>${c.descripcion}</p>` : ''}</section>
    <section class="carta"><h2>Alumnado</h2>
      ${tabla(['Alumno', 'Teléfono', 'Alta', 'Dto.', 'Estado', 'Vencido'], alumnos.map((a) => html`
        <tr class="clic" data-ir="#/alumnos/${a.alumno_id}"><td>${a.alumno}</td><td>${a.telefono || '—'}</td><td>${fecha(a.fecha_alta)}</td>
        <td>${a.descuento_pct ? `${a.descuento_pct} %` : '—'}</td><td>${chip(a.estado)}</td>
        <td class="num">${a.vencido_cent ? chip('vencida', eur(a.vencido_cent)) : '—'}</td></tr>`))}
    </section>`;
}

function formCurso(c = {}) {
  return modal(c.id ? 'Editar curso' : 'Nuevo curso', 'curso', html`<div class="campos">
    <label class="ancho">Nombre *<input name="nombre" required maxlength="150" value="${c.nombre || ''}" placeholder="Inglés B1 · Curso 2026-27"></label>
    <label>Fecha de inicio *<input name="fecha_inicio" type="date" required value="${c.fecha_inicio || ''}"></label>
    <label>Fecha de fin<input name="fecha_fin" type="date" value="${c.fecha_fin || ''}"></label>
    <label>Plazas<input name="plazas" type="number" min="1" value="${c.plazas || ''}"><div class="ayuda">Vacío = sin límite.</div></label>
    <label>Importe de matrícula (€)<input name="importe_matricula" inputmode="decimal" value="${eurInput(c.importe_matricula_cent)}">
      <div class="ayuda">Se cobra una vez, el día del alta.</div></label>
    <label>Importe de cada cuota (€)<input name="importe_cuota" inputmode="decimal" value="${eurInput(c.importe_cuota_cent)}"></label>
    <label>Número de cuotas<input name="num_cuotas" type="number" min="1" max="60" required value="${c.num_cuotas || 1}">
      <div class="ayuda">Mensuales desde el mes de inicio. 1 = pago único.</div></label>
    <label>Día de cobro (1-28)<input name="dia_cobro" type="number" min="1" max="28" required value="${c.dia_cobro || 5}"></label>
    <label class="ancho">Descripción<textarea name="descripcion" maxlength="2000">${c.descripcion || ''}</textarea></label>
    ${c.id ? html`<p class="ancho ayuda">Los cambios de importes solo afectan a las matrículas nuevas; las cuotas ya generadas se editan desde la ficha de cada alumno.</p>` : ''}
  </div>`, { id: c.id });
}

// ---------------------------------------------------------------------------
// Matrículas
// ---------------------------------------------------------------------------
async function vistaMatriculas() {
  const f = estado.filtros.matriculas;
  const lista = await api(`/api/matriculas${f.estado ? `?estado=${f.estado}` : ''}`);
  const pest = [['activa', 'Activas'], ['baja', 'Bajas'], ['finalizada', 'Finalizadas'], ['', 'Todas']];
  return html`
    <div class="cabecera"><h1>Matrículas</h1>
      <div class="acciones"><button class="primario" data-accion="nueva-matricula">+ Nueva matrícula</button></div></div>
    <div class="carta">
      <div class="pestanas">${pest.map(([v, t]) => html`<button class="${f.estado === v ? 'activo' : ''}" data-accion="filtro" data-filtro-clave="matriculas.estado" data-valor="${v}">${t}</button>`)}</div>
      ${tabla(['Alumno', 'Curso', 'Alta', 'Estado', 'Importe total', 'Pendiente'], lista.map((m) => html`
        <tr class="clic" data-ir="#/alumnos/${m.alumno_id}"><td><strong>${m.alumno}</strong></td><td>${m.curso}</td><td>${fecha(m.fecha_alta)}</td>
        <td>${chip(m.estado)}${m.descuento_pct ? html` <span class="peque suave">−${m.descuento_pct} %</span>` : ''}</td>
        <td class="num">${eur(m.total_cent)}</td><td class="num">${m.pendiente_cent ? eur(m.pendiente_cent) : '—'}</td></tr>`))}
      <p class="peque suave">${lista.length} matrícula(s)</p>
    </div>`;
}

async function formMatricula({ alumno, curso } = {}) {
  const [alumnos, cursos] = await Promise.all([api('/api/alumnos'), api('/api/cursos')]);
  if (!cursos.length) { aviso('Primero crea un curso.', true); return; }
  if (!alumnos.length) { aviso('Primero da de alta a un alumno.', true); return; }
  modal('Nueva matrícula', 'matricula', html`<div class="campos">
    <label class="ancho">Alumno *<select name="alumno_id" required><option value="">— Elige —</option>
      ${alumnos.map((a) => html`<option value="${a.id}" ${a.id === alumno ? raw('selected') : ''}>${a.apellidos ? `${a.apellidos}, ` : ''}${a.nombre}${a.dni ? ` · ${a.dni}` : ''}</option>`)}</select></label>
    <label class="ancho">Curso *<select name="curso_id" required><option value="">— Elige —</option>
      ${cursos.map((c) => html`<option value="${c.id}" ${c.id === curso ? raw('selected') : ''} ${c.plazas && c.matriculados >= c.plazas ? raw('disabled') : ''}>${c.nombre}${c.plazas ? ` (${c.matriculados}/${c.plazas})` : ''}</option>`)}</select></label>
    <label>Fecha de alta<input name="fecha_alta" type="date" required value="${hoy()}"></label>
    <label>Descuento en cuotas (%)<input name="descuento_pct" type="number" min="0" max="100" value="0">
      <div class="ayuda">Hermanos, familia numerosa, beca…</div></label>
    <label class="ancho">Notas<textarea name="notas" maxlength="1000"></textarea></label>
  </div><div class="plan" id="plan"></div>`, { textoBoton: 'Matricular' });
  actualizarPlan();
}

async function actualizarPlan() {
  const form = document.querySelector('form[data-form="matricula"]');
  const caja = document.getElementById('plan');
  if (!form || !caja) return;
  const d = Object.fromEntries(new FormData(form));
  if (!d.curso_id) { caja.innerHTML = '<p class="ayuda">Elige un curso para ver el plan de cobros.</p>'; return; }
  try {
    const plan = await api('/api/matriculas/previsualizar', { metodo: 'POST', datos: d });
    const total = plan.reduce((s, c) => s + c.importe_cent, 0);
    caja.innerHTML = html`<h3>Plan de cobros que se generará</h3>${tabla(['Concepto', 'Vencimiento', 'Importe'],
      plan.map((c) => html`<tr><td>${c.concepto}</td><td>${fecha(c.fecha_vencimiento)}</td><td class="num">${eur(c.importe_cent)}</td></tr>`),
      html`<tr><td colspan="2">Total</td><td class="num">${eur(total)}</td></tr>`)}`.s;
  } catch (e) { caja.innerHTML = html`<p class="error-form">${e.message}</p>`.s; }
}

// ---------------------------------------------------------------------------
// Cobros y pagos
// ---------------------------------------------------------------------------
async function vistaCobros() {
  const f = estado.filtros.cobros;
  const qs = new URLSearchParams({ estado: f.estado, q: f.q, curso_id: f.curso_id, hasta: f.hasta });
  for (const [k, v] of [...qs]) if (!v) qs.delete(k);
  const [cuotas, cursos] = await Promise.all([api(`/api/cuotas?${qs}`), api('/api/cursos')]);
  const pest = [['vencida', 'Vencidas'], ['pendiente', 'Todas las pendientes'], ['pagada', 'Pagadas'], ['anulada', 'Anuladas']];
  return html`
    <div class="cabecera"><h1>Cobros</h1>
      <div class="acciones">${enlaceCsv('/api/export/cuotas.csv', 'Exportar pendientes (CSV)')}</div></div>
    <div class="carta">
      <div class="pestanas">${pest.map(([v, t]) => html`<button class="${f.estado === v ? 'activo' : ''}" data-accion="filtro" data-filtro-clave="cobros.estado" data-valor="${v}">${t}</button>`)}</div>
      <div class="filtros">
        <label>Buscar<input type="search" data-filtro="cobros.q" value="${f.q}" placeholder="Alumno o concepto"></label>
        <label>Curso<select data-filtro="cobros.curso_id"><option value="">Todos</option>
          ${cursos.map((c) => html`<option value="${c.id}" ${String(c.id) === f.curso_id ? raw('selected') : ''}>${c.nombre}</option>`)}</select></label>
        <label>Vencen hasta<input type="date" data-filtro="cobros.hasta" value="${f.hasta}"></label>
      </div>
      ${tablaCuotas(cuotas)}
    </div>`;
}

async function vistaPagos() {
  const f = estado.filtros.pagos;
  if (!f.desde) { f.desde = `${hoy().slice(0, 7)}-01`; f.hasta = hoy(); }
  const qs = new URLSearchParams({ desde: f.desde, hasta: f.hasta || '9999-12-31' });
  const pagos = await api(`/api/pagos?${qs}`);
  const porMetodo = {};
  for (const p of pagos) if (!p.anulado) porMetodo[p.metodo] = (porMetodo[p.metodo] || 0) + p.importe_cent;
  return html`
    <div class="cabecera"><h1>Pagos recibidos</h1>
      <div class="acciones">${enlaceCsv(`/api/export/pagos.csv?${qs}`, 'Exportar (CSV)')}</div></div>
    <div class="carta">
      <div class="filtros">
        <label>Desde<input type="date" data-filtro="pagos.desde" value="${f.desde}"></label>
        <label>Hasta<input type="date" data-filtro="pagos.hasta" value="${f.hasta}"></label>
        <div class="acciones">${Object.entries(porMetodo).map(([m, c]) => html`<span class="chip">${METODOS[m]}: ${eur(c)}</span>`)}</div>
      </div>
      ${tablaPagos(pagos)}
    </div>`;
}

async function formCobro(id) {
  const c = await api(`/api/cuotas/${id}`);
  if (c.estado !== 'pendiente') { aviso('La cuota ya no está pendiente.', true); return render(); }
  modal('Registrar cobro', 'cobro', html`
    <p><strong>${c.alumno}</strong><br>${c.concepto}<br>
    <span class="suave">Vence el ${fecha(c.fecha_vencimiento)} · Importe ${eur(c.importe_cent)}${c.pagado_cent ? ` · Ya pagado ${eur(c.pagado_cent)}` : ''}</span></p>
    <div class="campos">
      <label>Importe (€) *<input name="importe" inputmode="decimal" required value="${eurInput(c.pendiente_cent)}">
        <div class="ayuda">Puedes registrar un pago parcial.</div></label>
      <label>Fecha *<input name="fecha" type="date" required value="${hoy()}"></label>
      <label>Método *<select name="metodo" required>${Object.entries(METODOS).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></label>
      <label>Referencia<input name="referencia" maxlength="100" placeholder="Nº operación, concepto transferencia…"></label>
    </div>`, { id, textoBoton: 'Registrar cobro' });
}

// ---------------------------------------------------------------------------
// Recibo
// ---------------------------------------------------------------------------
async function vistaRecibo(id) {
  const { pago: p, academia: a } = await api(`/api/pagos/${id}`);
  return html`
    <div class="cabecera no-imprimir"><a href="#/pagos" class="peque">← Pagos</a>
      <div class="acciones"><button class="primario" data-accion="imprimir">Imprimir / guardar PDF</button></div></div>
    <article class="recibo">
      <div class="recibo-cab">
        <div><h1>${a.nombre}</h1><div class="peque suave">${a.cif ? `CIF ${a.cif}` : ''}${a.direccion ? html`<br>${a.direccion}` : ''}
          ${a.telefono || a.email ? html`<br>${[a.telefono, a.email].filter(Boolean).join(' · ')}` : ''}</div></div>
        <div class="num"><h2>RECIBO</h2><div><strong>${p.numero_recibo}</strong></div><div>${fecha(p.fecha)}</div></div>
      </div>
      ${p.anulado ? html`<p><span class="anulado-sello">ANULADO</span></p>` : ''}
      <div class="ficha">
        <div><span>Recibido de</span>${p.alumno}${p.alumno_dni ? html`<br>${p.alumno_dni}` : ''}</div>
        <div><span>Concepto</span>${p.concepto}</div>
        <div><span>Forma de pago</span>${METODOS[p.metodo]}${p.referencia ? html`<br><span class="peque">Ref.: ${p.referencia}</span>` : ''}</div>
      </div>
      <div class="importe">${eur(p.importe_cent)}</div>
      ${p.importe_cent < p.importe_cuota_cent ? html`<p class="num peque suave">Pago a cuenta de una cuota de ${eur(p.importe_cuota_cent)}.
        Pendiente actual: ${eur(p.pendiente_cent)}</p>` : ''}
      <p class="peque suave">Registrado por ${p.cobrado_por || '—'}. Este documento acredita el pago del importe indicado.</p>
    </article>`;
}

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------
async function vistaAjustes() {
  const a = estado.academia;
  const usuarios = esAdmin() ? await api('/api/usuarios') : [];
  return html`
    <div class="cabecera"><h1>Ajustes</h1></div>
    <section class="carta"><h2>Datos de la academia</h2>
      ${esAdmin() ? html`<form data-form="academia"><div class="error-form oculto"></div><div class="campos">
        <label>Nombre *<input name="nombre" required value="${a.nombre}"></label>
        <label>CIF/NIF<input name="cif" maxlength="20" value="${a.cif || ''}"></label>
        <label>Email<input name="email" type="email" value="${a.email || ''}"></label>
        <label>Teléfono<input name="telefono" value="${a.telefono || ''}"></label>
        <label class="ancho">Dirección<input name="direccion" value="${a.direccion || ''}"></label>
        <label>Serie de recibos<input name="serie_recibos" maxlength="10" value="${a.serie_recibos}">
          <div class="ayuda">Los recibos se numeran como ${a.serie_recibos}-AAAA-00001.</div></label>
        <div class="ancho"><button class="primario">Guardar</button></div>
      </div></form>` : html`<p>${a.nombre}</p><p class="suave">Solo el personal de administración puede cambiar estos datos.</p>`}
    </section>
    ${esAdmin() ? html`<section class="carta"><div class="cabecera"><h2>Equipo</h2>
        <button class="primario" data-accion="nuevo-usuario">+ Añadir usuario</button></div>
      ${tabla(['Nombre', 'Email', 'Rol', 'Estado', ''], usuarios.map((u) => html`<tr>
        <td>${u.nombre}</td><td>${u.email}</td><td>${u.rol === 'admin' ? 'Administración' : 'Secretaría'}</td>
        <td>${chip(u.activo ? 'activa' : 'baja', u.activo ? 'activo' : 'desactivado')}</td>
        <td>${u.id !== estado.usuario.id ? html`<div class="acciones">
          <button class="mini" data-accion="rol-usuario" data-id="${u.id}" data-rol="${u.rol === 'admin' ? 'secretaria' : 'admin'}" data-activo="${u.activo}">
            ${u.rol === 'admin' ? 'Pasar a secretaría' : 'Hacer admin'}</button>
          <button class="mini ${u.activo ? 'peligro' : ''}" data-accion="rol-usuario" data-id="${u.id}" data-rol="${u.rol}" data-activo="${u.activo ? 0 : 1}">
            ${u.activo ? 'Desactivar' : 'Reactivar'}</button></div>` : html`<span class="suave peque">Tú</span>`}</td></tr>`))}
      <p class="peque suave">Secretaría puede gestionar alumnos, matrículas y cobros. Administración, además, cursos, anulaciones, ajustes y equipo.</p>
    </section>` : ''}`;
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
function modal(titulo, nombreForm, cuerpo, { id, textoBoton = 'Guardar' } = {}) {
  const dlg = document.getElementById('modal');
  document.getElementById('modal-cuerpo').innerHTML = html`<form data-form="${nombreForm}" data-id="${id || ''}" novalidate>
    <div class="modal-cab"><h2>${titulo}</h2><button type="button" class="cerrar" data-accion="cerrar" aria-label="Cerrar">×</button></div>
    <div class="modal-cuerpo"><div class="error-form oculto"></div>${cuerpo}</div>
    <div class="modal-pie"><button type="button" data-accion="cerrar">Cancelar</button><button class="primario" type="submit">${textoBoton}</button></div>
  </form>`.s;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('input:not([type=hidden]), select, textarea')?.focus();
}
const cerrarModal = () => document.getElementById('modal').close();

// ---------------------------------------------------------------------------
// Formularios
// ---------------------------------------------------------------------------
const FORMULARIOS = {
  async login(d) {
    await api('/api/login', { metodo: 'POST', datos: d });
    estado.usuario = undefined; navegar('#/panel');
  },
  async registro(d) {
    await api('/api/registro', { metodo: 'POST', datos: d });
    estado.usuario = undefined; navegar('#/cursos');
    setTimeout(() => aviso('¡Cuenta creada! Empieza creando tus cursos.'), 300);
  },
  async alumno(d, id) {
    if (id) {
      await api(`/api/alumnos/${id}`, { metodo: 'PUT', datos: d });
      cerrarModal(); aviso('Alumno guardado'); return render();
    }
    const r = await api('/api/alumnos', { metodo: 'POST', datos: d });
    cerrarModal(); aviso('Alumno guardado'); navegar(`#/alumnos/${r.id}`);
  },
  async curso(d, id) {
    if (id) await api(`/api/cursos/${id}`, { metodo: 'PUT', datos: d });
    else await api('/api/cursos', { metodo: 'POST', datos: d });
    cerrarModal(); aviso('Curso guardado'); render();
  },
  async matricula(d) {
    await api('/api/matriculas', { metodo: 'POST', datos: d });
    cerrarModal(); aviso('Matrícula creada y cuotas generadas');
    navegar(`#/alumnos/${d.alumno_id}`);
  },
  async cobro(d, id) {
    const r = await api('/api/pagos', { metodo: 'POST', datos: { ...d, cuota_id: id } });
    document.getElementById('modal-cuerpo').innerHTML = html`<div class="modal-cab"><h2>Cobro registrado</h2></div>
      <div class="modal-cuerpo"><p>Se ha registrado el pago de <strong>${d.importe} €</strong>.</p></div>
      <div class="modal-pie"><button type="button" data-accion="cerrar">Cerrar</button>
      <a class="boton primario" href="#/recibo/${r.id}" data-accion="cerrar-y-seguir">Ver recibo</a></div>`.s;
    render();
  },
  async cuota(d, id) {
    await api(`/api/cuotas/${id}`, { metodo: 'PUT', datos: d });
    cerrarModal(); aviso('Cuota actualizada'); render();
  },
  async cargo(d, id) {
    await api('/api/cuotas', { metodo: 'POST', datos: { ...d, matricula_id: id } });
    cerrarModal(); aviso('Cargo añadido'); render();
  },
  async baja(d, id) {
    const r = await api(`/api/matriculas/${id}/baja`, { metodo: 'POST', datos: d });
    cerrarModal(); aviso(`Baja registrada. ${r.cuotasAnuladas} cuota(s) futuras anuladas.`); render();
  },
  async academia(d) {
    await api('/api/academia', { metodo: 'PUT', datos: d });
    estado.usuario = undefined; aviso('Datos guardados'); render();
  },
  async confirmar() {
    const { ruta, datos, ok } = pendienteConfirmar;
    await api(ruta, { metodo: 'POST', datos });
    cerrarModal(); aviso(ok); render();
  },
  nada() { cerrarModal(); },
  async reiniciar() {
    await DEMO.restablecer();
    cerrarModal(); estado.usuario = undefined; aviso('Datos de ejemplo restablecidos'); navegar('#/panel');
  },
  async usuario(d) {
    await api('/api/usuarios', { metodo: 'POST', datos: d });
    cerrarModal(); aviso('Usuario creado'); render();
  },
};

let pendienteConfirmar = null;
function confirmarYPost(texto, ruta, datos, ok) {
  pendienteConfirmar = { ruta, datos, ok };
  modal('Confirmar', 'confirmar', html`<p>${texto}</p>`, { textoBoton: 'Sí, continuar' });
}

const ACCIONES = {
  cerrar: cerrarModal,
  'cerrar-y-seguir': cerrarModal,
  imprimir: () => (DEMO ? aviso('En la demo no se puede imprimir. En la aplicación instalada se abre el diálogo de impresión o PDF.') : window.print()),
  async exportar(ds) {
    const texto = await (await fetch(ds.url, { credentials: 'same-origin' })).text();
    modal('Exportación CSV', 'nada', html`<p class="ayuda">En la aplicación instalada se descarga como fichero. Aquí puedes copiarlo y pegarlo en una hoja de cálculo.</p>
      <textarea id="csv-texto" class="csv" readonly>${texto.replace(/^\uFEFF/, '')}</textarea>
      <p><button type="button" data-accion="copiar-csv">Copiar al portapapeles</button></p>`, { textoBoton: 'Cerrar' });
  },
  async 'copiar-csv'() {
    const caja = document.getElementById('csv-texto');
    try { await navigator.clipboard.writeText(caja.value); aviso('Copiado'); } catch { caja.select(); aviso('Selecciona el texto y cópialo con Ctrl+C / Cmd+C'); }
  },
  'demo-reiniciar': () => {
    pendienteConfirmar = null;
    modal('Restablecer la demo', 'reiniciar', html`<p>Se borrarán los cambios que hayas hecho y se cargarán de nuevo los datos de ejemplo.</p>`, { textoBoton: 'Restablecer' });
  },
  'modo-acceso': () => { estado.modoAcceso = estado.modoAcceso === 'login' ? 'registro' : 'login'; render(); },
  async salir() { await api('/api/logout', { metodo: 'POST' }).catch(() => {}); estado.usuario = null; navegar('#/panel'); },
  filtro(ds) { const [v, k] = ds.filtroClave.split('.'); estado.filtros[v][k] = ds.valor; render(); },
  'nuevo-alumno': () => formAlumno(),
  async 'editar-alumno'(ds) { formAlumno((await api(`/api/alumnos/${ds.id}`)).alumno); },
  'archivar-alumno': (ds) => confirmarYPost(ds.archivar === '1' ? '¿Archivar este alumno?' : '¿Recuperar este alumno?',
    `/api/alumnos/${ds.id}/archivar`, { archivar: ds.archivar === '1' }, 'Hecho'),
  'nuevo-curso': () => formCurso(),
  async 'editar-curso'(ds) { formCurso((await api(`/api/cursos/${ds.id}`)).curso); },
  'archivar-curso': (ds) => confirmarYPost(ds.archivar === '1' ? '¿Archivar este curso? No admitirá nuevas matrículas.' : '¿Recuperar este curso?',
    `/api/cursos/${ds.id}/archivar`, { archivar: ds.archivar === '1' }, 'Hecho'),
  'nueva-matricula': (ds) => formMatricula({ alumno: Number(ds.alumno) || null, curso: Number(ds.curso) || null }),
  'finalizar-matricula': (ds) => confirmarYPost('¿Marcar la matrícula como finalizada? Las cuotas pendientes se mantienen.',
    `/api/matriculas/${ds.id}/finalizar`, {}, 'Matrícula finalizada'),
  'baja-matricula': (ds) => modal('Dar de baja la matrícula', 'baja', html`
    <label>Fecha de baja<input name="fecha_baja" type="date" required value="${hoy()}"></label>
    <p class="ayuda">Se anularán las cuotas pendientes (sin pagos) que venzan después de esta fecha. Las vencidas se mantienen.</p>`,
  { id: ds.id, textoBoton: 'Dar de baja' }),
  'nuevo-cargo': (ds) => modal('Añadir cargo a la matrícula', 'cargo', html`<div class="campos">
    <label class="ancho">Concepto *<input name="concepto" required maxlength="200" placeholder="Libro de texto, examen oficial…"></label>
    <label>Importe (€) *<input name="importe" inputmode="decimal" required></label>
    <label>Vencimiento<input name="fecha_vencimiento" type="date" value="${hoy()}"></label></div>`, { id: ds.id, textoBoton: 'Añadir' }),
  cobrar: (ds) => formCobro(Number(ds.id)),
  'editar-cuota': (ds) => modal('Editar cuota', 'cuota', html`<div class="campos">
    <label class="ancho">Concepto *<input name="concepto" required maxlength="200" value="${ds.concepto}"></label>
    <label>Importe (€) *<input name="importe" inputmode="decimal" required value="${ds.importe}"></label>
    <label>Vencimiento *<input name="fecha_vencimiento" type="date" required value="${ds.vencimiento}"></label></div>`, { id: ds.id }),
  'anular-cuota': (ds) => confirmarYPost('¿Anular esta cuota? Dejará de contar como pendiente.', `/api/cuotas/${ds.id}/anular`, {}, 'Cuota anulada'),
  'anular-pago': (ds) => confirmarYPost('¿Anular este pago? La cuota volverá a quedar pendiente. El recibo se conserva marcado como anulado.',
    `/api/pagos/${ds.id}/anular`, {}, 'Pago anulado'),
  'nuevo-usuario': () => modal('Añadir usuario', 'usuario', html`<div class="campos">
    <label>Nombre *<input name="nombre" required></label><label>Email *<input name="email" type="email" required></label>
    <label>Contraseña inicial *<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
    <label>Rol<select name="rol"><option value="secretaria">Secretaría</option><option value="admin">Administración</option></select></label></div>`),
  async 'rol-usuario'(ds) {
    try {
      await api(`/api/usuarios/${ds.id}`, { metodo: 'PUT', datos: { rol: ds.rol, activo: ds.activo === '1' } });
      aviso('Usuario actualizado'); render();
    } catch (e) { aviso(e.message, true); }
  },
};

// ---------------------------------------------------------------------------
// Eventos (delegados)
// ---------------------------------------------------------------------------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-accion]');
  if (el) {
    const fn = ACCIONES[el.dataset.accion];
    if (!fn) return;
    if (el.tagName !== 'A' || DEMO) e.preventDefault();
    if (el.tagName === 'A' && DEMO && el.getAttribute('href').startsWith('#')) navegar(el.getAttribute('href'));
    try { await fn(el.dataset, e); } catch (err) { aviso(err.message, true); }
    return;
  }
  const enlace = e.target.closest('a[href^="#"]');
  if (enlace && DEMO) { e.preventDefault(); return navegar(enlace.getAttribute('href')); }
  if (e.target.closest('a, button, input, select, label')) return;
  const fila = e.target.closest('[data-ir]');
  if (fila) navegar(fila.dataset.ir);
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const caja = form.querySelector('.error-form');
  if (!form.checkValidity()) {
    const malo = form.querySelector(':invalid');
    caja.textContent = `Revisa el campo «${malo.closest('label')?.firstChild?.textContent.trim().replace(/\s*\*$/, '') || malo.name}».`;
    caja.classList.remove('oculto');
    malo.focus();
    return;
  }
  const boton = form.querySelector('[type=submit]');
  boton.disabled = true;
  try {
    await FORMULARIOS[form.dataset.form](Object.fromEntries(new FormData(form)), form.dataset.id ? Number(form.dataset.id) : null);
  } catch (err) {
    caja.textContent = err.message;
    caja.classList.remove('oculto');
  } finally { boton.disabled = false; }
});

let temporizadorFiltro;
function alFiltrar(e) {
  const el = e.target.closest('[data-filtro]');
  if (el) {
    const [v, k] = el.dataset.filtro.split('.');
    estado.filtros[v][k] = el.type === 'checkbox' ? el.checked : el.value;
    clearTimeout(temporizadorFiltro);
    enfocar = el.dataset.filtro;
    temporizadorFiltro = setTimeout(render, el.type === 'search' ? 250 : 0);
    return;
  }
  if (e.type === 'change' && e.target.closest('form[data-form="matricula"]')) actualizarPlan();
}
document.addEventListener('input', (e) => { if (e.target.type === 'search') alFiltrar(e); });
document.addEventListener('change', (e) => { if (e.target.type !== 'search') alFiltrar(e); });

if (!DEMO) window.addEventListener('hashchange', () => { if (document.getElementById('modal').open) cerrarModal(); render(); });
render();
