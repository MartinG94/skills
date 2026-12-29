# Lectura de digitalcv.discovery v1

La exportación es una selección fechada del proyecto. Puede omitir sesiones, todas las tareas o hallazgos completos si falta alguna de sus fuentes. Nunca infieras cobertura total del proyecto a partir de esta muestra.

## Integridad y lectura manual

1. Verificá un objeto raíz, `format` igual a `digitalcv.discovery`, `schemaVersion` numérico igual a 1, `exportedAt` y un único `project.id`. El proyecto aporta nombre, código, organización, descripción y campos opcionales `objective`, `domain` y `scope`. Un texto vacío es información faltante.
2. Comprobá identificadores únicos. Cada `sessions[].participantId` referencia `participants[].id` y el rol de esa sesión figura en `roles`. Cada `interviewId` referencia una edición en `interviews`. `questionnaireId` agrupa las ediciones. El número visible de sesión solo tiene sentido dentro de su edición.
3. En cada edición recorré `intro.fields`, `intro.review` y `blocks[].sections[].cases[].questions`. Usá el `id` de cada pregunta para buscar una sola respuesta por `field` en cada sesión de esa edición. Conservá `intro.topics` como encuadre inicial, sujeto a correcciones. Para entender un diagrama leé `alt` y, si importa la secuencia, sus nodos en `columns` y conexiones en `edges` en el JSON original. Puede estar en sección, grupo o pregunta.
4. Separá las sesiones `delivered` de las `in_progress`, incluidas las reabiertas. Un campo `answer` de un borrador sigue siendo provisorio. `na` se refiere a esa pregunta de esa sesión. `review` puede retener texto tentativo. `pending` identifica una respuesta pendiente, incluso si fue editada. `version: 0` indica ausencia de registro. `choice` puede contener una indicación antigua para el grupo.
5. Verificá que `pending.questions` enumere exactamente las preguntas `pending` y `review` por sesión y que `pending.findingCodes` coincida con los hallazgos abiertos o en validación. `pending.tasks` contiene tareas seleccionadas del analista. Un pendiente de la muestra puede quedar fuera del alcance del informe.
6. Un hallazgo admite cero o muchas evidencias. Para cada cita buscá la sesión por `sessionId`, la edición por `interviewId` y la respuesta por `field`. Compará `round` y `version` con la ronda de la sesión y la versión de esa respuesta. Si alguna cambió, `changed` debe ser verdadero y `original` debe contener el campo y versión citados, su enunciado, estado y texto. La cita histórica mantiene su referencia. Mostrá aparte la referencia vigente. Una cita inválida o duplicada en la misma ficha requiere revisión.
7. Admití selecciones con solo notas independientes o tareas. Si no hay entrevistas, exponé esa limitación. Evitá deducir testimonios o inventar actores.

## Convención de citas

Indicá una vez el proyecto `PR-…` y la fecha de exportación. Indexá cada sesión `S-…` con su alias de participante `P-…`, su rol, edición `E-…` y estado. Para cada declaración usá el identificador que devuelve el lector, por ejemplo `S-0011223344556677/r2/respuesta_031/v3`. La misma convención vale para la revisión inicial. La revisión de la sesión y la de un hallazgo son independientes de la versión de respuesta.

`check` comprueba la presencia del proyecto, que haya referencias si se exportaron sesiones y que los alias, citas de respuestas y códigos HAL reconocidos existan, incluidas las citas históricas. Es una ayuda para encontrar errores de transcripción. Revisá por separado la correspondencia entre edición y sesión, los estados, el contenido, las revisiones HAL, las omisiones y la confidencialidad del texto.
