# Decidir qué merece seguimiento

Agrupá documentos y respuestas por evento y condición. Usá evidencia que cuestione tu lectura, además de la que la respalda. Un acuerdo registrado es distinto de una inferencia del análisis.

| Situación | Criterio |
| --- | --- |
| Expresiones equivalentes | Unificá el concepto y citá las variantes. |
| Condiciones diferentes | Explicá cuándo ocurre cada variante. Si son compatibles, conservá ambas. |
| Condición desconocida | Pedí el dato que permitiría distinguir los casos. |
| Un registro parece apartarse del procedimiento | Contrastá fechas, alcance y posibles excepciones. Si solo hay descripciones, proponé revisar los originales antes de afirmar incumplimiento. |
| Versiones incompatibles sobre el mismo evento | Documentá el desacuerdo y qué registro o actor podría aclararlo. |
| Hallazgo existente | Vinculá evidencias que lo amplían, sin volver a numerarlo. Solo `resolved` indica cierre. |
| Fuente fuera de alcance | Indicá brevemente el límite correspondiente y apartala del razonamiento principal. |

## Ficha propuesta

Solo cuando aporte algo nuevo, registrá una propuesta local con clave `PROP-…`. Evitá asignarle un código HAL del sistema. Usá las referencias exactas de las fuentes en `evidence`. Pueden ser exclusivamente documentales. Usá Markdown salvo que se pida una salida estructurada. En JSON, esta es la forma de una propuesta ficticia.

```json
{
  "id": "PROP-01",
  "kind": "ambiguity",
  "title": "Criterio de recepción en el turno tarde",
  "process": "Recepción de mercadería",
  "priority": "medium",
  "status": "open",
  "observation": "Una fuente cuenta entregas previstas y la otra describe lo descargado. Falta saber si cubren el mismo turno.",
  "question": "Para un mismo turno y depósito, ¿qué evento se registra como recepción?",
  "evidence": ["S-0011223344556677/r1/respuesta_031/v1", "S-1122334455667788/r2/respuesta_012/v2"],
  "relatedFindings": []
}
```

Elegí `discrepancy`, `ambiguity`, `missing`, `improvement`, `rule`, `risk` o `need`. Para un riesgo puede bastar una declaración concreta. Justificá la prioridad sugerida por impacto o bloqueo y dejala sin asignar si faltan datos. Las propuestas son borradores locales para el analista. Un hallazgo resuelto cuestionado por evidencia nueva sigue resuelto en la fuente.

## Qué trabajo sigue

Revisá las convenciones y las skills disponibles en el repositorio del cliente. Usá el nombre declarado por la instalación local. Solo recomendá o ejecutá los productos que aporten al encargo.

| Necesidad | Siguiente paso posible |
| --- | --- |
| Falta delimitar partes interesadas o expectativas | `stakeholderMatrix`, si hay material para caracterizar actores. |
| Aclarar cómo ocurre hoy un proceso | `bpmnExtractor` con secuencia, actores y excepciones sustentadas. |
| Formular requisitos funcionales, reglas o restricciones | `requirementsExtractor` con alcance confirmado y fuentes citadas. |
| Especificar interacciones y escenarios | `useCaseExtractor` una vez acordados actores y objetivos. |
| Modelar conceptos del negocio | `domainModelGen` con glosario y evidencia suficiente. Reservá `domainDesign` para el diseño de la solución. |
| Precisar atributos de calidad | `qualityScenarioSpecifier` con estímulos y criterios medibles a validar. |

Para cada paso propuesto indicá insumo, razón, producto y dudas que impiden concluirlo. Si otra skill falta, describí la tarea en términos del producto esperado. Mantené las fuentes y acuerdos revisables en el repositorio de destino.
