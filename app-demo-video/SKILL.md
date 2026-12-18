---
name: app-demo-video
description: Crea o mejora videos cortos y fluidos que muestran una aplicación en uso. Usá esta skill para grabar recorridos de productos web, Android o Three.js, convertir capturas de interfaces en demos animadas y exportar un MP4 de portfolio, una vista previa liviana y una portada WebP. Incluye guion, cursor, toques, acercamientos y reproducción en bucle.
---

# Demos de aplicaciones

Entregá los archivos reproducibles y el guion editable. Si el pedido es solo una consulta, explicá el proceso sin generar archivos.

## Elegir el recorrido

1. Identificá qué resuelve la aplicación. Elegí una acción con resultado visible. Para una tarjeta de portfolio, apuntá a 3 o 4 tomas en 12 a 18 segundos, sin sonido.
2. Buscá el build local, un APK de prueba o capturas autorizadas. Usá datos ficticios y mantené todo el trabajo fuera de directorios públicos. Si falta una fuente, pedí solo lo necesario. Presentá una maqueta como tal.
3. Leé [Captura](references/captura.md) para preparar el origen y [Guion y montaje](references/guion.md) para editar tiempos, cámara, cursor y rótulos. Verificá que el recorrido reproduzca funciones reales.

## Producir el video

Usá Node.js 24 y npm. En PowerShell, ubicá `scripts/demo.mjs` junto a este archivo. El ejemplo supone la instalación personal de Codex.

```powershell
$cli = Join-Path $HOME '.codex/skills/app-demo-video/scripts/demo.mjs'
$work = Join-Path $PWD 'tmp/demo-producto'
node $cli init $work web
npm.cmd ci --prefix $work --ignore-scripts --no-audit --no-fund
```

`init` necesita una carpeta nueva. Usá `phone` para móvil. La plantilla `web` trae una aplicación de ejemplo con Three.js. Para otro producto, reemplazá el ejemplo y adaptá `demo.json` antes de capturar.

```powershell
node $cli doctor $work
node $cli capture $work
node $cli proof $work
```

Inspeccioná la hoja de revisión y corregí los encuadres. Volvé a capturar si cambian las interacciones o los tiempos de una secuencia. Para ajustes de composición alcanza con repetir `proof`.

```powershell
node $cli render $work
```

## Revisar y entregar

- `render` exporta y verifica ambos MP4. Repetí los controles con `verify`. Usá `all` para capturar, renderizar y verificar en una sola ejecución.
- Revisá visualmente los clics, transiciones, legibilidad, datos sensibles y unión del bucle. Corregí y repetí si hace falta.
- Entregá los dos MP4, el WebP y la ubicación del guion. Informá duración, resolución, fps y peso. Conservá los originales. Publicá o reemplazá material del sitio solo por pedido del usuario.
