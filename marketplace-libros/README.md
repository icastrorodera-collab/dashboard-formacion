# Hojas Sueltas · Marketplace de libros

Marketplace de libros nuevos y de segunda mano donde cualquier usuario puede comprar y vender.
Es una aplicación web de un solo archivo (`index.html`): HTML, CSS y JavaScript sin dependencias
ni servidor. Los datos se guardan en el `localStorage` del navegador.

## Cómo abrirlo

Abre `index.html` en el navegador (doble clic o `python3 -m http.server` y visita
`http://localhost:8000/marketplace-libros/`).

## Funcionalidades

**Comprador**
- Catálogo con búsqueda (título, autor, ISBN; sin distinguir acentos), filtros por género, estado,
  idioma y precio, y ordenación (recientes, precio, título, valoración del vendedor).
- Ficha del libro con datos del ejemplar, vendedor y su valoración, otras ofertas del mismo título
  y libros relacionados.
- Favoritos.
- Carrito multivendedor: el pedido se agrupa por vendedor, con envío de 3,90 € por vendedor y gratis
  a partir de 35 € del mismo vendedor. Control de stock.
- Checkout con validación (dirección, código postal, correo). **El pago es simulado**: no se cobra
  ni se piden datos bancarios.
- «Mis compras»: estado por vendedor (pendiente → enviado → entregado), cancelación mientras esté
  pendiente (devuelve el stock), confirmación de recepción y valoración del vendedor (1-5 ★ + comentario).

**Vendedor**
- Publicar, editar, retirar/volver a publicar y eliminar anuncios, con vista previa de portada y
  cálculo de lo que se cobra tras la comisión de la plataforma (8 %).
- «Mi tienda»: indicadores (anuncios activos, libros vendidos, ingresos netos, envíos pendientes,
  valoración media), listado de ventas con botón «Marcar enviado» y gestión de anuncios.
- Página pública de cada vendedor con su catálogo y sus valoraciones.

**Simulación de la demo**: los vendedores de ejemplo envían tus compras a los pocos segundos y los
compradores de ejemplo confirman la recepción de lo que tú envías, para poder recorrer todo el flujo.
El enlace «Restablecer datos de ejemplo» del pie vuelve al estado inicial.

## Parámetros

Al principio del `<script>`: `COMMISSION`, `SHIPPING`, `FREE_SHIPPING_FROM`, `GENRES` y `CONDITIONS`.

## Siguientes pasos para producción

Esta versión es un prototipo funcional en el navegador. Para operar de verdad haría falta:
backend y base de datos compartida, autenticación de usuarios, pasarela de pago con split payments
para marketplaces (p. ej. Stripe Connect o similar), etiquetas y seguimiento de envíos, subida de
fotos reales del ejemplar, moderación de anuncios, emails transaccionales, y los textos legales
(condiciones, privacidad RGPD/LOPDGDD, LSSI, desistimiento de 14 días para compras a vendedores
profesionales).

Los vendedores y valoraciones de ejemplo son ficticios; los títulos son obras de dominio público.
