'use strict';
// Rutas de la API REST. Cada consulta se filtra por academia_id (aislamiento entre academias).
const auth = require('./auth');
const svc = require('./servicios');
const { transaccion } = require('./db');
const {
  HttpError, hoy, aCentimos, texto, obligatorio, entero, fecha, email, dniValido, csv,
} = require('./util');

const orden = new Intl.Collator('es', { sensitivity: 'base' });
const METODOS = ['efectivo', 'tarjeta', 'transferencia', 'bizum', 'domiciliacion'];

function rutas(db) {
  const r = [];
  const ruta = (metodo, patron, fn, opciones = {}) => {
    const claves = [];
    const re = new RegExp('^' + patron.replace(/:(\w+)/g, (_, k) => { claves.push(k); return '(\\d+)'; }) + '$');
    r.push({ metodo, re, claves, fn, ...opciones });
  };
  const publica = { publica: true };
  const soloAdmin = { rol: 'admin' };

  // ---------- Cuenta y sesión ----------
  ruta('POST', '/api/registro', ({ body, ctx }) => {
    const academia = obligatorio(body.academia, 'nombre de la academia');
    const nombre = obligatorio(body.nombre, 'tu nombre');
    const correo = email(body.email);
    const password = String(body.password || '');
    if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
    if (db.prepare('SELECT 1 FROM usuarios WHERE email = ?').get(correo)) {
      throw new HttpError(409, 'Ya existe una cuenta con ese email');
    }
    const usuarioId = transaccion(db, () => {
      const { lastInsertRowid: aid } = db.prepare('INSERT INTO academias (nombre, email) VALUES (?, ?)')
        .run(academia, correo);
      const { lastInsertRowid: uid } = db.prepare(`INSERT INTO usuarios
        (academia_id, nombre, email, password_hash, rol) VALUES (?, ?, ?, ?, 'admin')`)
        .run(aid, nombre, correo, auth.hashPassword(password));
      return Number(uid);
    });
    ctx.setSesion(auth.crearSesion(db, usuarioId));
    return { status: 201, body: { ok: true } };
  }, publica);

  ruta('POST', '/api/login', ({ body, ctx }) => {
    const correo = String(body.email || '').trim().toLowerCase();
    const clave = `${ctx.ip}|${correo}`;
    if (!auth.limitarLogin(clave)) throw new HttpError(429, 'Demasiados intentos. Prueba dentro de 15 minutos');
    const u = db.prepare('SELECT * FROM usuarios WHERE email = ? AND activo = 1').get(correo);
    if (!u || !auth.verificarPassword(String(body.password || ''), u.password_hash)) {
      throw new HttpError(401, 'Email o contraseña incorrectos');
    }
    auth.resetearLogin(clave);
    ctx.setSesion(auth.crearSesion(db, u.id));
    return { ok: true };
  }, publica);

  ruta('POST', '/api/logout', ({ ctx }) => {
    auth.cerrarSesion(db, ctx.token);
    ctx.setSesion(null);
    return { ok: true };
  }, publica);

  ruta('GET', '/api/me', ({ u }) => {
    const academia = db.prepare('SELECT * FROM academias WHERE id = ?').get(u.academia_id);
    return { usuario: u, academia, hoy: hoy() };
  });

  ruta('PUT', '/api/academia', ({ u, body }) => {
    db.prepare(`UPDATE academias SET nombre = ?, cif = ?, email = ?, telefono = ?, direccion = ?,
      serie_recibos = ? WHERE id = ?`).run(
      obligatorio(body.nombre, 'nombre'), texto(body.cif, 20), email(body.email, { opcional: true }),
      texto(body.telefono, 30), texto(body.direccion, 300),
      (texto(body.serie_recibos, 10) || 'R').replace(/[^A-Za-z0-9]/g, '') || 'R', u.academia_id);
    return { ok: true };
  }, soloAdmin);

  // ---------- Equipo ----------
  ruta('GET', '/api/usuarios', ({ u }) => db.prepare(`SELECT id, nombre, email, rol, activo, creado_en
    FROM usuarios WHERE academia_id = ? ORDER BY nombre`).all(u.academia_id), soloAdmin);

  ruta('POST', '/api/usuarios', ({ u, body }) => {
    const correo = email(body.email);
    const rol = body.rol === 'admin' ? 'admin' : 'secretaria';
    const password = String(body.password || '');
    if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
    if (db.prepare('SELECT 1 FROM usuarios WHERE email = ?').get(correo)) {
      throw new HttpError(409, 'Ya existe un usuario con ese email');
    }
    const { lastInsertRowid } = db.prepare(`INSERT INTO usuarios (academia_id, nombre, email, password_hash, rol)
      VALUES (?, ?, ?, ?, ?)`).run(u.academia_id, obligatorio(body.nombre, 'nombre'), correo,
      auth.hashPassword(password), rol);
    return { status: 201, body: { id: Number(lastInsertRowid) } };
  }, soloAdmin);

  ruta('PUT', '/api/usuarios/:id', ({ u, p, body }) => {
    if (p.id === u.id) throw new HttpError(400, 'No puedes desactivarte ni cambiar tu propio rol');
    const { changes } = db.prepare('UPDATE usuarios SET rol = ?, activo = ? WHERE id = ? AND academia_id = ?')
      .run(body.rol === 'admin' ? 'admin' : 'secretaria', body.activo ? 1 : 0, p.id, u.academia_id);
    if (!changes) throw new HttpError(404, 'Usuario no encontrado');
    if (!body.activo) db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(p.id);
    return { ok: true };
  }, soloAdmin);

  // ---------- Alumnos ----------
  const datosAlumno = (b) => {
    const dni = texto(b.dni, 20);
    if (dni && !dniValido(dni)) throw new HttpError(400, 'El DNI/NIE no es válido');
    return [
      obligatorio(b.nombre, 'nombre', 100), texto(b.apellidos, 150) || '',
      dni ? dni.toUpperCase().replace(/[\s-]/g, '') : null,
      email(b.email, { opcional: true }), texto(b.telefono, 30),
      fecha(b.fecha_nacimiento, 'fecha de nacimiento', { opcional: true }), texto(b.direccion, 300),
      texto(b.tutor_nombre, 150), texto(b.tutor_telefono, 30),
      texto(b.iban, 34)?.replace(/\s/g, '').toUpperCase() ?? null, texto(b.notas, 2000),
    ];
  };

  ruta('GET', '/api/alumnos', ({ u, q }) => {
    const busca = `%${(q.get('q') || '').trim()}%`;
    const archivados = q.get('archivados') === '1' ? 0 : 1;
    return db.prepare(`SELECT a.*,
        (SELECT COUNT(*) FROM matriculas m WHERE m.alumno_id = a.id AND m.estado = 'activa') AS matriculas_activas,
        (SELECT COALESCE(SUM(pendiente_cent),0) FROM v_cuotas c
          WHERE c.alumno_id = a.id AND c.estado = 'pendiente' AND c.fecha_vencimiento < ?) AS vencido_cent
      FROM alumnos a
      WHERE a.academia_id = ? AND a.activo = ?
        AND (a.nombre || ' ' || a.apellidos || ' ' || COALESCE(a.dni,'') || ' ' || COALESCE(a.email,'')
             || ' ' || COALESCE(a.telefono,'')) LIKE ?
      ORDER BY a.apellidos, a.nombre LIMIT 500`).all(hoy(), u.academia_id, archivados, busca)
      .sort((x, y) => orden.compare(x.apellidos, y.apellidos) || orden.compare(x.nombre, y.nombre));
  });

  ruta('GET', '/api/alumnos/:id', ({ u, p }) => {
    const alumno = db.prepare('SELECT * FROM alumnos WHERE id = ? AND academia_id = ?').get(p.id, u.academia_id);
    if (!alumno) throw new HttpError(404, 'Alumno no encontrado');
    const matriculas = db.prepare(`SELECT m.*, c.nombre AS curso FROM matriculas m
      JOIN cursos c ON c.id = m.curso_id WHERE m.alumno_id = ? ORDER BY m.fecha_alta DESC`).all(p.id);
    const cuotas = db.prepare(`SELECT * FROM v_cuotas WHERE alumno_id = ? AND academia_id = ?
      ORDER BY fecha_vencimiento, id`).all(p.id, u.academia_id);
    const pagos = db.prepare(`SELECT p.*, c.concepto FROM pagos p JOIN v_cuotas c ON c.id = p.cuota_id
      WHERE c.alumno_id = ? AND p.academia_id = ? ORDER BY p.fecha DESC, p.id DESC`).all(p.id, u.academia_id);
    return { alumno, matriculas, cuotas, pagos, hoy: hoy() };
  });

  ruta('POST', '/api/alumnos', ({ u, body }) => {
    const { lastInsertRowid } = db.prepare(`INSERT INTO alumnos
      (nombre, apellidos, dni, email, telefono, fecha_nacimiento, direccion, tutor_nombre, tutor_telefono,
       iban, notas, academia_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(...datosAlumno(body), u.academia_id);
    return { status: 201, body: { id: Number(lastInsertRowid) } };
  });

  ruta('PUT', '/api/alumnos/:id', ({ u, p, body }) => {
    const { changes } = db.prepare(`UPDATE alumnos SET nombre=?, apellidos=?, dni=?, email=?, telefono=?,
      fecha_nacimiento=?, direccion=?, tutor_nombre=?, tutor_telefono=?, iban=?, notas=?
      WHERE id = ? AND academia_id = ?`).run(...datosAlumno(body), p.id, u.academia_id);
    if (!changes) throw new HttpError(404, 'Alumno no encontrado');
    return { ok: true };
  });

  ruta('POST', '/api/alumnos/:id/archivar', ({ u, p, body }) => {
    const activo = body.archivar === false ? 1 : 0;
    if (!activo) {
      const act = db.prepare(`SELECT 1 FROM matriculas WHERE alumno_id = ? AND academia_id = ? AND estado = 'activa'`)
        .get(p.id, u.academia_id);
      if (act) throw new HttpError(409, 'Da de baja antes sus matrículas activas');
    }
    const { changes } = db.prepare('UPDATE alumnos SET activo = ? WHERE id = ? AND academia_id = ?')
      .run(activo, p.id, u.academia_id);
    if (!changes) throw new HttpError(404, 'Alumno no encontrado');
    return { ok: true };
  });

  // ---------- Cursos ----------
  const datosCurso = (b) => {
    const inicio = fecha(b.fecha_inicio, 'fecha de inicio');
    const fin = fecha(b.fecha_fin, 'fecha de fin', { opcional: true });
    if (fin && fin < inicio) throw new HttpError(400, 'La fecha de fin es anterior a la de inicio');
    const cent = (v, campo) => {
      const c = v === undefined || v === null || v === '' ? 0 : aCentimos(v, campo);
      if (c < 0) throw new HttpError(400, `El ${campo} no puede ser negativo`);
      return c;
    };
    return [
      obligatorio(b.nombre, 'nombre', 150), texto(b.descripcion, 2000), inicio, fin,
      b.plazas === '' || b.plazas == null ? null : entero(b.plazas, 'plazas', { min: 1, max: 10000 }),
      cent(b.importe_matricula, 'importe de matrícula'), cent(b.importe_cuota, 'importe de cuota'),
      entero(b.num_cuotas, 'número de cuotas', { min: 1, max: 60, defecto: 1 }),
      entero(b.dia_cobro, 'día de cobro', { min: 1, max: 28, defecto: 5 }),
    ];
  };

  ruta('GET', '/api/cursos', ({ u, q }) => db.prepare(`SELECT c.*,
      (SELECT COUNT(*) FROM matriculas m WHERE m.curso_id = c.id AND m.estado = 'activa') AS matriculados
    FROM cursos c WHERE c.academia_id = ? AND c.activo = ? ORDER BY c.fecha_inicio DESC, c.nombre`)
    .all(u.academia_id, q.get('archivados') === '1' ? 0 : 1));

  ruta('GET', '/api/cursos/:id', ({ u, p }) => {
    const curso = db.prepare('SELECT * FROM cursos WHERE id = ? AND academia_id = ?').get(p.id, u.academia_id);
    if (!curso) throw new HttpError(404, 'Curso no encontrado');
    const alumnos = db.prepare(`SELECT m.id AS matricula_id, m.estado, m.fecha_alta, m.fecha_baja, m.descuento_pct,
        a.id AS alumno_id, TRIM(a.nombre || ' ' || a.apellidos) AS alumno, a.telefono, a.email,
        (SELECT COALESCE(SUM(pendiente_cent),0) FROM v_cuotas c WHERE c.matricula_id = m.id
           AND c.estado = 'pendiente' AND c.fecha_vencimiento < ?) AS vencido_cent
      FROM matriculas m JOIN alumnos a ON a.id = m.alumno_id
      WHERE m.curso_id = ? ORDER BY m.estado, a.apellidos, a.nombre`).all(hoy(), p.id);
    return { curso, alumnos };
  });

  ruta('POST', '/api/cursos', ({ u, body }) => {
    const { lastInsertRowid } = db.prepare(`INSERT INTO cursos (nombre, descripcion, fecha_inicio, fecha_fin, plazas,
      importe_matricula_cent, importe_cuota_cent, num_cuotas, dia_cobro, academia_id) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(...datosCurso(body), u.academia_id);
    return { status: 201, body: { id: Number(lastInsertRowid) } };
  }, soloAdmin);

  // Editar un curso no cambia las cuotas ya generadas: solo afecta a matrículas nuevas.
  ruta('PUT', '/api/cursos/:id', ({ u, p, body }) => {
    const { changes } = db.prepare(`UPDATE cursos SET nombre=?, descripcion=?, fecha_inicio=?, fecha_fin=?,
      plazas=?, importe_matricula_cent=?, importe_cuota_cent=?, num_cuotas=?, dia_cobro=?
      WHERE id = ? AND academia_id = ?`).run(...datosCurso(body), p.id, u.academia_id);
    if (!changes) throw new HttpError(404, 'Curso no encontrado');
    return { ok: true };
  }, soloAdmin);

  ruta('POST', '/api/cursos/:id/archivar', ({ u, p, body }) => {
    const { changes } = db.prepare('UPDATE cursos SET activo = ? WHERE id = ? AND academia_id = ?')
      .run(body.archivar === false ? 1 : 0, p.id, u.academia_id);
    if (!changes) throw new HttpError(404, 'Curso no encontrado');
    return { ok: true };
  }, soloAdmin);

  // ---------- Matrículas ----------
  ruta('GET', '/api/matriculas', ({ u, q }) => {
    const estado = q.get('estado');
    const filtro = ['activa', 'baja', 'finalizada'].includes(estado) ? estado : null;
    return db.prepare(`SELECT m.*, TRIM(a.nombre || ' ' || a.apellidos) AS alumno, c.nombre AS curso,
        (SELECT COALESCE(SUM(importe_cent),0) FROM cuotas x WHERE x.matricula_id = m.id AND x.estado != 'anulada') AS total_cent,
        (SELECT COALESCE(SUM(pendiente_cent),0) FROM v_cuotas x WHERE x.matricula_id = m.id AND x.estado = 'pendiente') AS pendiente_cent
      FROM matriculas m JOIN alumnos a ON a.id = m.alumno_id JOIN cursos c ON c.id = m.curso_id
      WHERE m.academia_id = ? AND (? IS NULL OR m.estado = ?)
      ORDER BY m.fecha_alta DESC, m.id DESC LIMIT 1000`).all(u.academia_id, filtro, filtro);
  });

  ruta('POST', '/api/matriculas/previsualizar', ({ u, body }) => {
    const curso = db.prepare('SELECT * FROM cursos WHERE id = ? AND academia_id = ?')
      .get(entero(body.curso_id, 'curso'), u.academia_id);
    if (!curso) throw new HttpError(404, 'Curso no encontrado');
    return svc.planDeCuotas(curso, {
      fechaAlta: fecha(body.fecha_alta || hoy(), 'fecha de alta'),
      descuentoPct: entero(body.descuento_pct, 'descuento', { min: 0, max: 100, defecto: 0 }),
    });
  });

  ruta('POST', '/api/matriculas', ({ u, body }) => {
    const id = svc.crearMatricula(db, u.academia_id, {
      alumnoId: entero(body.alumno_id, 'alumno'),
      cursoId: entero(body.curso_id, 'curso'),
      fechaAlta: fecha(body.fecha_alta || hoy(), 'fecha de alta'),
      descuentoPct: entero(body.descuento_pct, 'descuento', { min: 0, max: 100, defecto: 0 }),
      notas: texto(body.notas, 1000),
    });
    return { status: 201, body: { id } };
  });

  ruta('POST', '/api/matriculas/:id/baja', ({ u, p, body }) =>
    svc.bajaMatricula(db, u.academia_id, p.id, fecha(body.fecha_baja || hoy(), 'fecha de baja')));

  ruta('POST', '/api/matriculas/:id/finalizar', ({ u, p }) => {
    const { changes } = db.prepare(`UPDATE matriculas SET estado = 'finalizada'
      WHERE id = ? AND academia_id = ? AND estado = 'activa'`).run(p.id, u.academia_id);
    if (!changes) throw new HttpError(409, 'La matrícula no existe o no está activa');
    return { ok: true };
  });

  // ---------- Cuotas (recibos a cobrar) ----------
  ruta('GET', '/api/cuotas', ({ u, q }) => {
    const h = hoy();
    const estado = q.get('estado') || 'pendiente';
    const conds = ['academia_id = ?'];
    const params = [u.academia_id];
    if (estado === 'vencida') { conds.push(`estado = 'pendiente' AND fecha_vencimiento < ?`); params.push(h); }
    else if (['pendiente', 'pagada', 'anulada'].includes(estado)) { conds.push('estado = ?'); params.push(estado); }
    if (q.get('hasta')) { conds.push('fecha_vencimiento <= ?'); params.push(fecha(q.get('hasta'), 'hasta')); }
    if (q.get('desde')) { conds.push('fecha_vencimiento >= ?'); params.push(fecha(q.get('desde'), 'desde')); }
    if (q.get('curso_id')) { conds.push('curso_id = ?'); params.push(entero(q.get('curso_id'), 'curso')); }
    if (q.get('q')) { conds.push(`(alumno || ' ' || concepto) LIKE ?`); params.push(`%${q.get('q')}%`); }
    return db.prepare(`SELECT * FROM v_cuotas WHERE ${conds.join(' AND ')}
      ORDER BY fecha_vencimiento, alumno LIMIT 2000`).all(...params);
  });

  ruta('GET', '/api/cuotas/:id', ({ u, p }) => {
    const c = db.prepare('SELECT * FROM v_cuotas WHERE id = ? AND academia_id = ?').get(p.id, u.academia_id);
    if (!c) throw new HttpError(404, 'Cuota no encontrada');
    return c;
  });

  ruta('POST', '/api/cuotas', ({ u, body }) => {
    const m = db.prepare('SELECT id FROM matriculas WHERE id = ? AND academia_id = ?')
      .get(entero(body.matricula_id, 'matrícula'), u.academia_id);
    if (!m) throw new HttpError(404, 'Matrícula no encontrada');
    const importe = aCentimos(body.importe);
    if (importe <= 0) throw new HttpError(400, 'El importe debe ser mayor que cero');
    const { lastInsertRowid } = db.prepare(`INSERT INTO cuotas
      (academia_id, matricula_id, concepto, importe_cent, fecha_vencimiento) VALUES (?, ?, ?, ?, ?)`)
      .run(u.academia_id, m.id, obligatorio(body.concepto, 'concepto'), importe,
        fecha(body.fecha_vencimiento || hoy(), 'vencimiento'));
    return { status: 201, body: { id: Number(lastInsertRowid) } };
  });

  ruta('PUT', '/api/cuotas/:id', ({ u, p, body }) => {
    const c = db.prepare('SELECT * FROM v_cuotas WHERE id = ? AND academia_id = ?').get(p.id, u.academia_id);
    if (!c) throw new HttpError(404, 'Cuota no encontrada');
    if (c.estado !== 'pendiente') throw new HttpError(409, 'Solo se pueden modificar cuotas pendientes');
    const importe = aCentimos(body.importe);
    if (importe < c.pagado_cent || importe <= 0) {
      throw new HttpError(400, 'El importe no puede ser inferior a lo ya pagado ni cero');
    }
    db.prepare('UPDATE cuotas SET concepto = ?, importe_cent = ?, fecha_vencimiento = ?, estado = ? WHERE id = ?')
      .run(obligatorio(body.concepto, 'concepto'), importe, fecha(body.fecha_vencimiento, 'vencimiento'),
        importe === c.pagado_cent ? 'pagada' : 'pendiente', p.id);
    return { ok: true };
  });

  ruta('POST', '/api/cuotas/:id/anular', ({ u, p }) => {
    const c = db.prepare('SELECT * FROM v_cuotas WHERE id = ? AND academia_id = ?').get(p.id, u.academia_id);
    if (!c) throw new HttpError(404, 'Cuota no encontrada');
    if (c.estado !== 'pendiente') throw new HttpError(409, 'Solo se pueden anular cuotas pendientes');
    if (c.pagado_cent > 0) throw new HttpError(409, 'La cuota tiene pagos: anúlalos primero');
    db.prepare(`UPDATE cuotas SET estado = 'anulada' WHERE id = ?`).run(p.id);
    return { ok: true };
  }, soloAdmin);

  // ---------- Pagos ----------
  ruta('GET', '/api/pagos', ({ u, q }) => {
    const desde = fecha(q.get('desde') || '1900-01-01', 'desde');
    const hasta = fecha(q.get('hasta') || '9999-12-31', 'hasta');
    return db.prepare(`SELECT p.*, c.alumno, c.alumno_id, c.concepto, c.curso, us.nombre AS cobrado_por
      FROM pagos p JOIN v_cuotas c ON c.id = p.cuota_id LEFT JOIN usuarios us ON us.id = p.usuario_id
      WHERE p.academia_id = ? AND p.fecha BETWEEN ? AND ?
      ORDER BY p.fecha DESC, p.id DESC LIMIT 2000`).all(u.academia_id, desde, hasta);
  });

  ruta('GET', '/api/pagos/:id', ({ u, p }) => {
    const pago = db.prepare(`SELECT p.*, c.concepto, c.curso, c.alumno, c.importe_cent AS importe_cuota_cent,
        c.pendiente_cent, a.dni AS alumno_dni, a.direccion AS alumno_direccion, us.nombre AS cobrado_por
      FROM pagos p JOIN v_cuotas c ON c.id = p.cuota_id JOIN alumnos a ON a.id = c.alumno_id
      LEFT JOIN usuarios us ON us.id = p.usuario_id
      WHERE p.id = ? AND p.academia_id = ?`).get(p.id, u.academia_id);
    if (!pago) throw new HttpError(404, 'Pago no encontrado');
    const academia = db.prepare('SELECT nombre, cif, email, telefono, direccion FROM academias WHERE id = ?')
      .get(u.academia_id);
    return { pago, academia };
  });

  ruta('POST', '/api/pagos', ({ u, body }) => {
    const metodo = String(body.metodo || '');
    if (!METODOS.includes(metodo)) throw new HttpError(400, 'Método de pago no válido');
    const id = svc.registrarPago(db, u.academia_id, u.id, {
      cuotaId: entero(body.cuota_id, 'cuota'),
      importeCent: body.importe === undefined || body.importe === '' ? undefined : aCentimos(body.importe),
      fecha: fecha(body.fecha || hoy(), 'fecha'),
      metodo,
      referencia: texto(body.referencia, 100),
    });
    return { status: 201, body: { id } };
  });

  ruta('POST', '/api/pagos/:id/anular', ({ u, p }) => {
    svc.anularPago(db, u.academia_id, p.id);
    return { ok: true };
  }, soloAdmin);

  // ---------- Panel y exportaciones ----------
  ruta('GET', '/api/dashboard', ({ u }) => svc.resumen(db, u.academia_id));

  const eur = (c) => (c / 100).toFixed(2).replace('.', ',');
  ruta('GET', '/api/export/pagos.csv', ({ u, q }) => {
    const desde = fecha(q.get('desde') || '1900-01-01', 'desde');
    const hasta = fecha(q.get('hasta') || '9999-12-31', 'hasta');
    const filas = db.prepare(`SELECT p.*, c.alumno, c.concepto, c.curso FROM pagos p
      JOIN v_cuotas c ON c.id = p.cuota_id WHERE p.academia_id = ? AND p.fecha BETWEEN ? AND ?
      ORDER BY p.fecha, p.id`).all(u.academia_id, desde, hasta);
    return {
      csv: csv(filas, [
        { titulo: 'Recibo', valor: (f) => f.numero_recibo }, { titulo: 'Fecha', valor: (f) => f.fecha },
        { titulo: 'Alumno', valor: (f) => f.alumno }, { titulo: 'Curso', valor: (f) => f.curso },
        { titulo: 'Concepto', valor: (f) => f.concepto }, { titulo: 'Importe (€)', valor: (f) => eur(f.importe_cent) },
        { titulo: 'Método', valor: (f) => f.metodo }, { titulo: 'Referencia', valor: (f) => f.referencia },
        { titulo: 'Anulado', valor: (f) => (f.anulado ? 'sí' : 'no') },
      ]),
      nombre: `pagos_${desde}_${hasta}.csv`.replace(/1900-01-01_|_9999-12-31/g, ''),
    };
  });

  ruta('GET', '/api/export/cuotas.csv', ({ u }) => {
    const filas = db.prepare(`SELECT * FROM v_cuotas WHERE academia_id = ? AND estado = 'pendiente'
      ORDER BY fecha_vencimiento, alumno`).all(u.academia_id);
    const h = hoy();
    return {
      csv: csv(filas, [
        { titulo: 'Alumno', valor: (f) => f.alumno }, { titulo: 'Email', valor: (f) => f.alumno_email },
        { titulo: 'Teléfono', valor: (f) => f.alumno_telefono }, { titulo: 'Curso', valor: (f) => f.curso },
        { titulo: 'Concepto', valor: (f) => f.concepto }, { titulo: 'Vencimiento', valor: (f) => f.fecha_vencimiento },
        { titulo: 'Pendiente (€)', valor: (f) => eur(f.pendiente_cent) },
        { titulo: 'Vencida', valor: (f) => (f.fecha_vencimiento < h ? 'sí' : 'no') },
      ]),
      nombre: `cuotas_pendientes_${h}.csv`,
    };
  });

  return r;
}

module.exports = { rutas, METODOS };
