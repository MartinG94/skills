# Preparar las capturas

Elegí un origen por montaje. Las rutas relativas de `demo.json` parten de la carpeta creada por `init`. Instalá las dependencias en esa carpeta con el comando npm de la guía. Conservá `package-lock.json` para reproducir versiones.

## Web con Playwright y Chromium

Reemplazá el contenido de `web/` por el build estático de prueba. Incluí fuentes, íconos y archivos locales. Evitá copiar un repositorio completo o archivos de entorno. El navegador usa un contexto nuevo en `https://demo.invalid`. Intercepta solicitudes externas, bloquea WebSockets y service workers y responde a las rutas simuladas con JSON. No requiere un servidor HTTP.

```json
{
  "type": "web",
  "entry": "/turnos",
  "spa": true,
  "ready": "[data-demo-listo]",
  "viewport": [1440, 810],
  "scale": 1.5,
  "theme": "light",
  "mocks": {
    "/api/turnos": [{ "id": 1, "nombre": "Consulta de ejemplo" }]
  }
}
```

Usá ese objeto como `capture`. Adaptá `ready` a un selector visible. Las claves de `mocks` coinciden con la ruta, sin parámetros. Para acciones que cambian datos, prepará estado local o un simulador en el build de prueba.

Cada toma continúa desde la anterior. Sus `steps` se ejecutan antes de capturar. Usá una acción por objeto.

```json
[
  { "fill": "#buscar", "text": "Consulta" },
  { "press": "Enter" },
  { "waitFor": "[data-fila]" },
  { "scrollTo": "#detalle" },
  { "click": "#detalle" },
  { "waitFor": "[role=dialog]" }
]
```

El navegador espera fuentes y desactiva animaciones CSS durante la captura. Preferí esperar un selector a usar `{"waitMs": 300}`. Si falta el navegador, indicá `CHROME_PATH` con el ejecutable local o ejecutá `npx.cmd playwright install chromium` desde la carpeta del video.

### Three.js y otros movimientos continuos

Activá `"sequence": true` en las tomas animadas. Implementá este punto de entrada solo en el build de demostración. La plantilla [Forma](../assets/web/index.html) contiene un ejemplo ejecutable.

```js
window.renderDemoFrame = async ({ id, frame, time, fps, globalTime }) => {
  objeto.rotation.y = globalTime * 0.6;
  renderer.render(escena, camara);
};
```

`time` y `globalTime` son segundos desde el inicio de la toma y del video. `frame` empieza en cero. Pausá el bucle autónomo, esperá las texturas y dibujá un cuadro por llamada. Si el lienzo sale negro, probá `preserveDrawingBuffer: true` al crear el renderer de prueba. Ajustá la fase al intercalar capturas fijas. Evitá simular una rotación 3D deformando una foto.

## Android con Emulator y ADB

Ejecutá `init` con `phone`. Prepará un APK de confianza con datos ficticios y funcional sin conexión. Para Gradle, una compilación habitual es `.\gradlew.bat assembleDebug`. Comprobá el identificador de la variante y el nombre completo de la actividad de inicio.

Usá Android SDK con Platform Tools, Emulator y una imagen instalada. Definí `ANDROID_HOME` si hace falta. Buscá bajo `system-images` la carpeta que contiene `system.img`. Adaptá `capture` con sus tres componentes separados por barras.

```json
{
  "type": "android",
  "systemImage": "android-37.0/google_apis_playstore/x86_64",
  "apk": "app-demo.apk",
  "activity": "org.example.demo/org.example.demo.MainActivity",
  "port": 5584
}
```

El capturador usa un perfil temporal vacío de 720 × 1560, modo avión y un puerto par libre entre 5554 y 5682. Verifica el nombre del emulador, instala el APK, captura por ADB y cierra su propio perfil. Conservá los dispositivos del usuario intactos. Si el arranque falla, comprobá la imagen, la aceleración y el puerto.

Para la toma siguiente usá `"steps": [{"tap":[0.4,0.57]}, {"waitMs":500}]` o `{"swipe":[0.5,0.8,0.5,0.3]}`. Las coordenadas incluyen la barra de estado. Este modo captura estados de pantalla. Para animaciones nativas continuas usá fotogramas de una grabación autorizada.

## Imágenes o secuencias disponibles

Seleccioná `"capture":{"type":"images"}`, quitá `steps` y colocá `shots/<id>.png` por cada toma. Para secuencias usá `shots/<id>/000000.png` y numeración consecutiva hasta completar `round(seconds × fps)` cuadros. `capture` comprueba su presencia. Mantené la proporción en todo el conjunto.

Si partís de un clip local, generá la carpeta y extraé los cuadros. Por ejemplo, para tres segundos de material a 60 fps con FFmpeg disponible en PATH, usá `ffmpeg -n -i toma.mp4 -vf fps=60 -frames:v 180 -start_number 0 shots/giro/%06d.png`. Elegí una frecuencia coherente con el material. Duplicar cuadros de una grabación lenta no recupera movimiento.
