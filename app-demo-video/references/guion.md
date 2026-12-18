# Guion y montaje

## Diseñar una demostración breve

Mostrá un objetivo, una decisión y su resultado. En una agenda, por ejemplo, empezá por los horarios libres, elegí uno y terminá en la confirmación. En pantalla chica ampliá lo que importa. Reservá espacio para leer antes de cambiar de vista.

Para una demo de 15 segundos, probá esta distribución y ajustala al producto.

| Tiempo | Pantalla | Movimiento |
| --- | --- | --- |
| 0–4 s | Portada y contexto | Dejá que la aplicación llene el cuadro. |
| 4–8 s | Acción | Acercá la cámara y llevá el cursor al control. |
| 8–11 s | Respuesta | Mostrá el cambio en el lugar del clic. |
| 11–15 s | Resultado | Mantenelo legible y volvé a la portada. |

El motor incluye la entrada y la vuelta a portada dentro de las tomas inicial y final. Reservá los primeros 2,25 s y los últimos 1,4 s al planificar las interacciones. Evitá mover cámara y cursor en direcciones opuestas. Usá rótulos breves que identifiquen el resultado.

## Editar demo.json

Partí de [web.json](../assets/web.json) o [phone.json](../assets/phone.json). Cada objeto en `shots` representa un estado o secuencia.

- `slug` e `id` usan minúsculas ASCII, números, guion y guion bajo. Empezá con una letra o número y elegí un `id` único por toma.
- `title` y `subtitle` aparecen en portada. Elegí `layout` entre `desktop` y `phone`. Los valores de `icon` son `layers`, `calendar`, `leaf` y `phone`.
- `colors` lleva tres tonos de fondo y `accent` un color de alto contraste, en hexadecimal de seis dígitos. Las fuentes locales son Space Grotesk y Manrope.
- `fps` admite 24, 25, 30, 50 y 60. Usá 60 por defecto. El mínimo es 0,5 segundos por toma y 3 segundos en total.
- `label` es el rótulo. `seconds` incluye la transición de entrada. Usá `"transition":"cut"` para dos estados del mismo panel o `"slide"` para navegar a otra vista.

### Ejemplo de toma de escritorio

```json
{
  "id": "horario",
  "label": "Elegir un horario",
  "seconds": 4,
  "transition": "cut",
  "camera": [[0, 1, 0.5, 0.5], [1.6, 1.24, 0.63, 0.42]],
  "pointer": [[0, 0.46, 0.57], [3.2, 0.68, 0.41], [3.88, 0.68, 0.41, "click"]]
}
```

Medí las coordenadas en la captura original, antes del zoom. El origen es la esquina superior izquierda. Dividí cada valor en píxeles por el ancho o alto correspondiente. Los tiempos crecen en segundos desde el inicio de cada toma.

- `camera` usa `[tiempo, zoom, centroX, centroY]` con zoom desde 1. Para un corte continuo, copiá la posición final al inicio de la siguiente toma.
- `pointer` usa `[tiempo, x, y]` y acepta `"click"` como cuarto elemento. Dibuja el gesto. Ejecutá la acción real en `steps` de la toma siguiente, por ejemplo `[{"click":"#horario"}]`. Colocá el clic visual unos 120 ms antes del cambio.
- En móvil usá `detail` con `[x, y, ancho, alto]` para ampliar un recorte junto al teléfono. Solo los puntos `"click"` generan pulsos táctiles. Usá `tap` en la siguiente toma para cambiar el estado.

## Exportación y control

Node.js compone cada cuadro con `@napi-rs/canvas`, Sharp genera las imágenes y FFmpeg codifica video H.264, `yuv420p`, sin audio, con `faststart`. Se incluyen dependencias para FFmpeg y FFprobe. Podés indicar ejecutables propios mediante `FFMPEG_PATH` y `FFPROBE_PATH`.

| Archivo en `out/` | Uso |
| --- | --- |
| `<slug>.mp4` | Reproductor ampliado, 1920 × 1080. |
| `<slug>-preview.mp4` | Vista previa, 960 × 540. |
| `<slug>.webp` | Portada de 1440 × 810, alineada con el primer cuadro. |
| `<slug>-proof.png` | Hoja interna con portada y una muestra por toma. |

`proof` regenera las imágenes y `render` también reemplaza los MP4 del mismo nombre en el trabajo. Conservá otra versión con un `slug` distinto.

`verify` comprueba formato, tiempos, fps, cantidad de cuadros, decodificación y posición de los metadatos. Advierte sobre pausas prolongadas, saltos en el bucle y vistas previas demasiado pesadas. Mirá a velocidad normal ambos tamaños. Revisá rótulos, clics y transiciones. La hoja por sí sola puede omitir un dato privado o un salto de pocos cuadros.

Si el pedido incluye integrar la demo al sitio, usá la portada en reposo, cargá el video liviano al interactuar y reservá el grande para la ampliación. Respetá `prefers-reduced-motion` y ofrecé controles de reproducción.
