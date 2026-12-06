'use strict';
// Genera demo-build/: la aplicación completa funcionando solo en el navegador (sin servidor).
// Reutiliza tal cual src/api.js, src/servicios.js, src/util.js, src/esquema.js y src/demo-datos.js;
// solo cambian la base de datos (sql.js) y la sesión (demo/*.js).
// Uso: npm run build:demo
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const salida = path.join(raiz, 'demo-build');
const SQLJS = [
  'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/sql-asm.js',
  'https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/sql-asm.js',
];

const modulos = {
  util: 'src/util.js',
  esquema: 'src/esquema.js',
  servicios: 'src/servicios.js',
  api: 'src/api.js',
  'demo-datos': 'src/demo-datos.js',
  db: 'demo/db-navegador.js',
  auth: 'demo/auth-navegador.js',
  'servidor-navegador': 'demo/servidor-navegador.js',
};

const leer = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');
const definiciones = Object.entries(modulos).map(([nombre, rel]) =>
  `${JSON.stringify(nombre)}: function (require, module, exports) {\n${leer(rel)}\n}`).join(',\n');

const arranque = `/* Aula · demo en el navegador (generado por scripts/build-demo.js; no editar a mano) */
(function () {
  'use strict';
  const definiciones = {\n${definiciones}\n};
  const cache = {};
  function requerir(nombre) {
    const clave = nombre.replace(/^\\.\\//, '');
    if (cache[clave]) return cache[clave].exports;
    if (!definiciones[clave]) throw new Error('Módulo no disponible en la demo: ' + nombre);
    const module = { exports: {} };
    cache[clave] = module;
    definiciones[clave](requerir, module, module.exports);
    return module.exports;
  }

  let avisarListo;
  const listo = new Promise((r) => { avisarListo = r; });
  const servidor = requerir('servidor-navegador');
  servidor.instalar(listo);
  window.AULA_DEMO = { restablecer: async () => { await listo; return servidor.restablecer(); } };

  const fuentes = ${JSON.stringify(SQLJS)};
  function cargar(i) {
    return new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = fuentes[i];
      s.onload = ok;
      s.onerror = () => (i + 1 < fuentes.length ? cargar(i + 1).then(ok, ko) : ko(new Error('no se pudo descargar SQLite')));
      document.head.appendChild(s);
    });
  }
  cargar(0)
    .then(() => window.initSqlJs())
    .then((SQL) => { servidor.iniciar(SQL); avisarListo(); })
    .catch((e) => {
      const app = document.getElementById('app');
      if (app) app.innerHTML = '<p class="cargando">No se pudo iniciar la demo (' + String(e.message).replace(/[<>&]/g, '') + '). Recarga la página.</p>';
    });
})();
`;

const favicon = 'data:image/svg+xml,' + encodeURIComponent(leer('public/favicon.svg').trim());

fs.rmSync(salida, { recursive: true, force: true });
fs.mkdirSync(salida, { recursive: true });

let index = leer('public/index.html')
  .replace('<title>Aula · Matrículas y pagos</title>', '<title>Aula · Demo matrículas y pagos</title>')
  .replace('href="/favicon.svg"', `href="${favicon}"`)
  .replace('href="/styles.css"', 'href="styles.css"')
  .replace('<script src="/app.js" defer></script>', '<script src="aula-demo.js" defer></script>\n  <script src="app.js" defer></script>')
  .replace('<p class="cargando">Cargando…</p>', '<p class="cargando">Cargando la demo…</p>');
if (!index.includes('aula-demo.js') || !index.includes('styles.css"')) throw new Error('index.html ha cambiado: revisa build-demo.js');

const app = leer('public/app.js').split('/favicon.svg').join(favicon);
const estilos = ':root { color-scheme: light; }\n' + leer('public/styles.css');

fs.writeFileSync(path.join(salida, 'index.html'), index);
fs.writeFileSync(path.join(salida, 'app.js'), app);
fs.writeFileSync(path.join(salida, 'styles.css'), estilos);
fs.writeFileSync(path.join(salida, 'aula-demo.js'), arranque);
console.log(`Demo generada en ${salida}`);
