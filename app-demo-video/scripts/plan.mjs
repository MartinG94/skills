import fs from 'node:fs';
import path from 'node:path';

const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
const id = (s) =>
  typeof s === 'string' &&
  /^[a-z0-9][a-z0-9_-]{0,63}$/.test(s) &&
  !/^(con|aux|nul|prn|com\d|lpt\d)$/i.test(s);
const color = (s) => /^#[\da-f]{6}$/i.test(s);
function check(ok, text) {
  if (!ok) throw Error('Revisá demo.json. ' + text);
}

export function imagePath(dir, shot, frame = 0) {
  const n = String(frame).padStart(6, '0');
  return path.join(dir, 'shots', shot.sequence ? shot.id + '/' + n + '.png' : shot.id + '.png');
}

export function readPlan(dir) {
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'demo.json'), 'utf8').replace(/^\uFEFF/, ''));
  plan.fps ??= 60;
  plan.layout ??= 'desktop';
  plan.icon ??= plan.layout === 'phone' ? 'phone' : 'layers';
  plan.capture ??= { type: 'images' };
  plan.accent ??= '#77edda';
  plan.colors ??= ['#071324', '#224774', '#423675'];
  check(id(plan.slug), 'slug debe ser un nombre de archivo simple en minúsculas.');
  check(
    [plan.title, plan.subtitle].every((s) => typeof s === 'string' && s.trim()),
    'Faltan title o subtitle.'
  );
  check(
    color(plan.accent) &&
      Array.isArray(plan.colors) &&
      plan.colors.length === 3 &&
      plan.colors.every(color),
    'Usá tres fondos y un acento en #RRGGBB.'
  );
  check(['layers', 'leaf', 'phone', 'calendar'].includes(plan.icon), 'Icono desconocido.');
  check([24, 25, 30, 50, 60].includes(plan.fps), 'fps debe ser 24, 25, 30, 50 o 60.');
  check(['desktop', 'phone'].includes(plan.layout), 'layout debe ser desktop o phone.');
  check(['web', 'android', 'images'].includes(plan.capture.type), 'Origen no admitido.');
  check(Array.isArray(plan.shots) && plan.shots.length, 'Faltan tomas.');
  let count = 0;
  const ids = new Set();
  for (const shot of plan.shots) {
    check(id(shot.id) && !ids.has(shot.id), 'Identificador de toma inválido o repetido.');
    ids.add(shot.id);
    const fail = (valid, text) => check(valid, shot.id + ' · ' + text);
    fail(typeof shot.label === 'string' && shot.label.trim(), 'Falta el texto de label.');
    fail(
      shot.sequence === undefined || typeof shot.sequence === 'boolean',
      'sequence debe ser true o false.'
    );
    fail(Number.isFinite(shot.seconds) && shot.seconds >= 0.5, 'La duración mínima es medio segundo.');
    shot.start = count;
    shot.frames = Math.round(shot.seconds * plan.fps);
    count += shot.frames;
    shot.transition ??= 'slide';
    fail(['slide', 'cut'].includes(shot.transition), 'Transición no válida.');
    fail(
      !shot.sequence || plan.capture.type !== 'android',
      'ADB captura estados. Usá images para secuencias preparadas.'
    );
    fail(shot.steps === undefined || Array.isArray(shot.steps), 'steps tiene que ser una lista.');
    fail(
      plan.capture.type !== 'images' || !shot.steps?.length,
      'Con images prepará cada toma antes de componerla y quitá steps.'
    );
    if (shot.detail) {
      fail(Array.isArray(shot.detail), 'detail debe ser un rectángulo.');
      const [x, y, w, h] = shot.detail;
      fail(
        plan.layout === 'phone' &&
          shot.detail.length === 4 &&
          shot.detail.every(unit) &&
          w * h > 0 &&
          x + w <= 1 &&
          y + h <= 1,
        'El recorte de detalle debe estar dentro del teléfono.'
      );
    }
    for (const key of ['pointer', 'camera']) {
      const keys = shot[key] || [];
      fail(Array.isArray(keys), key + ' debe ser una lista.');
      keys.forEach((point, i) => {
        fail(
          Array.isArray(point) && (point.length === 4 || (key === 'pointer' && point.length === 3)),
          'Punto de ' + key + ' inválido.'
        );
        const [t, a, b, c] = point;
        fail(
          Number.isFinite(t) && t >= 0 && t <= shot.seconds && (!i || t > keys[i - 1][0]),
          'Tiempos de ' + key + ' fuera de orden o duración.'
        );
        fail(
          key === 'camera'
            ? plan.layout === 'desktop' && Number.isFinite(a) && a >= 1 && unit(b) && unit(c)
            : unit(a) && unit(b) && (c === undefined || c === 'click'),
          'Coordenadas o valores de ' + key + ' inválidos.'
        );
      });
    }
  }
  plan.frames = count;
  plan.seconds = count / plan.fps;
  check(plan.seconds >= 3, 'El montaje con portada requiere al menos 3 segundos.');
  return plan;
}
