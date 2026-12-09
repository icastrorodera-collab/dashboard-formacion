# dashboard-formacion

## mapa-aprendizaje.html · Prototipo de analítica del aprendizaje

La analítica web (embudos, mapas de calor, grabaciones de sesión, segmentos) aplicada a cómo aprende
cada alumno de un curso de RCP y DEA, para personalizar la formación. Es un único HTML sin
dependencias: ábrelo en el navegador.

| Vista | Qué muestra |
|---|---|
| **Grupo** | Hallazgo principal, KPIs, mapa de dominio alumno × concepto, puntos de fricción, embudo por módulo, confianza frente a acierto, errores conceptuales y perfiles detectados |
| **Alumno** | Ruta personalizada propuesta, dominio por concepto, perfil y trayectoria (eventos) |
| **Modo alumno** | Mini-lección de 6 preguntas que registra en directo tiempos, cambios de respuesta, pistas, confianza y salidas de pestaña; exporta los eventos como xAPI |
| **Qué medimos** | Equivalencias marketing ↔ aprendizaje, eventos capturados, reglas de personalización y checklist RGPD |

- Los 28 alumnos son **datos simulados**. En «Grupo → Cargar datos propios» se puede pegar un CSV
  (`alumno,grupo,concepto,dominio,confianza,repeticiones,pistas`).
- Las recomendaciones son reglas transparentes; el formador valida. No sustituye la práctica presencial.
- Contenido técnico según las recomendaciones ERC de soporte vital básico (revisar con las Guías ERC 2025 antes de usarlo con alumnos).
- Siguiente paso natural: recoger los eventos reales desde el LMS (Moodle) vía xAPI hacia un LRS.
