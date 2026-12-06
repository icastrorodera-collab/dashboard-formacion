# Aula · Matrículas y pagos para academias

SaaS multi-academia para gestionar **alumnos, cursos, matrículas, cuotas y cobros** de una academia de
estudios (idiomas, refuerzo escolar, oposiciones, informática…). Cada academia se registra, tiene su
propio equipo y solo ve sus datos.

## Funcionalidades

- **Registro de academias** y equipo con dos roles: *Administración* (todo) y *Secretaría* (alumnos,
  matrículas y cobros; sin cursos, anulaciones, ajustes ni equipo).
- **Alumnos**: ficha completa (DNI/NIE validado, contacto, tutor/a legal para menores, IBAN, notas),
  búsqueda y archivo.
- **Cursos**: fechas, plazas, importe de matrícula, cuota mensual, número de cuotas y día de cobro.
- **Matrículas** con control de plazas y duplicados. Al matricular se genera solo el **plan de cobros**
  (vista previa antes de confirmar):
  - matrícula el día del alta,
  - cuotas mensuales desde el inicio del curso,
  - sin cuotas de meses ya pasados si el alumno entra tarde,
  - descuento en % sobre las cuotas (hermanos, familia numerosa, becas…).
- **Bajas**: se anulan las cuotas futuras sin pagos; las vencidas se mantienen. También *finalizar*.
- **Cobros**: pagos totales o parciales en efectivo, tarjeta, transferencia, Bizum o domiciliación, con
  **recibo numerado** (serie configurable, `R-2026-00001`) imprimible o en PDF. Cargos extra (libros,
  exámenes) y edición de cuotas. Anular un pago conserva el recibo marcado como anulado.
- **Control de impagos**: cuotas vencidas, alumnos morosos y recordatorio por email con un clic.
- **Panel**: cobrado del mes, previsión a 30 días, pendiente, vencido, matrículas activas, gráfico de
  cobros de 12 meses y ocupación de cursos.
- **Exportación CSV** (compatible con Excel en español) de pagos y de cuotas pendientes.

## Puesta en marcha

Requisitos: **Node.js 22.13 o superior**. No hay dependencias que instalar (usa `node:sqlite`).

```bash
npm run seed    # opcional: crea una academia de demostración con datos ficticios
npm start       # http://localhost:3000
npm test        # pruebas automáticas
```

Demo sin servidor (todo en el navegador, con los mismos módulos de `src/`):

```bash
npm run build:demo   # genera demo-build/: ábrela en un servidor estático cualquiera
```

Acceso de demostración: `demo@academia.test` / `demo1234` (administración) y
`secretaria@academia.test` / `demo1234` (secretaría).

Variables de entorno:

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP |
| `DB_PATH` | `data/academia.db` | Fichero SQLite |
| `NODE_ENV` | — | Con `production` la cookie de sesión se marca `Secure` (requiere HTTPS) |
| `TZ_ACADEMIA` | `Europe/Madrid` | Zona horaria para calcular «hoy» y los vencimientos |

## Arquitectura

```
src/server.js     Servidor HTTP nativo: API JSON, estáticos, cabeceras de seguridad, CSRF
src/api.js        Rutas REST (todas filtradas por academia)
src/servicios.js  Lógica de negocio: plan de cuotas, matrícula, baja, cobros, panel
src/db.js         Esquema SQLite y vista v_cuotas (pagado/pendiente calculado)
src/auth.js       Contraseñas con scrypt, sesiones con token opaco (guardado como hash)
src/util.js       Dinero en céntimos, fechas, validaciones, CSV
public/           Interfaz web (SPA sin dependencias)
src/demo-datos.js Datos ficticios de demostración (los usan seed.js y la demo)
scripts/seed.js   Crea la base de datos de demostración
demo/             Adaptadores para la demo en el navegador (sql.js en lugar de node:sqlite)
scripts/build-demo.js  Empaqueta la demo en demo-build/
test/             Pruebas con node:test
```

Decisiones:

- Importes siempre en **céntimos enteros**; la interfaz acepta `80,50` o `1.200,00`.
- Lo pagado y lo pendiente se **calculan** desde los pagos (vista `v_cuotas`), no se duplican.
- Seguridad: cookie `HttpOnly; SameSite=Lax`, peticiones de escritura solo JSON y del mismo origen,
  CSP estricta sin código en línea, límite de intentos de acceso, aislamiento por `academia_id` en cada
  consulta, CSV protegido contra inyección de fórmulas.

## API (resumen)

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/registro`, `/api/login`, `/api/logout` | Cuenta y sesión |
| GET/PUT | `/api/me`, `/api/academia` | Sesión actual y datos de la academia |
| GET/POST/PUT | `/api/usuarios[/:id]` | Equipo (admin) |
| GET/POST/PUT | `/api/alumnos[/:id]`, `POST /api/alumnos/:id/archivar` | Alumnos |
| GET/POST/PUT | `/api/cursos[/:id]`, `POST /api/cursos/:id/archivar` | Cursos |
| GET/POST | `/api/matriculas`, `POST /api/matriculas/previsualizar` | Matrículas y plan de cobros |
| POST | `/api/matriculas/:id/baja`, `/api/matriculas/:id/finalizar` | Cambios de estado |
| GET/POST/PUT | `/api/cuotas[/:id]`, `POST /api/cuotas/:id/anular` | Cuotas (filtros: `estado=vencida|pendiente|pagada|anulada`, `q`, `curso_id`, `desde`, `hasta`) |
| GET/POST | `/api/pagos[/:id]`, `POST /api/pagos/:id/anular` | Pagos y recibos |
| GET | `/api/dashboard` | Cifras del panel |
| GET | `/api/export/pagos.csv`, `/api/export/cuotas.csv` | Exportaciones |

## Siguientes pasos para producción

- **Pasarela de pago online** (Stripe, Redsys) para que las familias paguen con enlace.
- **Remesas SEPA** (fichero XML pain.008) para cobrar las domiciliaciones con el banco; requiere guardar
  la referencia y fecha de firma del **mandato SEPA** de cada alumno.
- **Facturación**: los recibos acreditan el pago pero no son facturas. Si la academia debe emitir
  facturas, revisar con su asesoría la exención de IVA de la enseñanza (art. 20.Uno.9.º LIVA) y la
  normativa de facturación aplicable (Verifactu / TicketBAI).
- **RGPD**: los datos de alumnos (y de menores) son datos personales. Antes de usarlo con datos reales:
  alojamiento en la UE, copias de seguridad cifradas, contrato de encargo de tratamiento con cada
  academia, cláusula informativa en la hoja de matrícula y política de conservación.
- Envío automático de recordatorios por email/SMS, recuperación de contraseña y portal para familias.
- Para muchas academias o mucho tráfico, migrar de SQLite a PostgreSQL (el SQL es estándar).
