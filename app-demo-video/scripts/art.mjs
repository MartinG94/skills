import path from 'node:path';

export function compositor({ dir, req, plan }) {
  const { createCanvas, GlobalFonts, Path2D } = req('@napi-rs/canvas');
  const W = 1920,
    H = 1080;
  for (const [name, font, weight] of [
    ['Title', 'space-grotesk', 700],
    ['Body', 'manrope', 600]
  ]) {
    const face = path.join(
      dir,
      'node_modules',
      '@fontsource',
      font,
      'files',
      font + '-latin-' + weight + '-normal.woff2'
    );
    GlobalFonts.registerFromPath(face, name);
  }
  const frame = createCanvas(W, H),
    c = frame.getContext('2d');
  const white = '#f7fbff';
  const min = Math.min,
    max = Math.max,
    PI = Math.PI;
  const sat = (n) => max(0, min(1, n)),
    mix = (a, b, u) => a + (b - a) * u;
  const e = (t, a = 0, b = 1) => {
    let u = sat((t - a) / (b - a));
    return u * u * u * (10 + u * (-15 + 6 * u));
  };
  const ramp = (t, a, b) => {
    let u = sat((t - a) / (b - a));
    return u * u * (3 - 2 * u);
  };
  const pulse = (x, w) => Math.exp((-x * x) / (w * w));
  function at(keys, t, arc = false) {
    let j = keys.findIndex((k) => k[0] > t);
    if (j <= 0) return keys[j === 0 ? 0 : keys.length - 1].slice(1);
    const a = keys[j - 1],
      b = keys[j],
      v = e(t, a[0], b[0]);
    const vals = a.slice(1).map((x, i) => mix(x, b[i + 1], v));
    if (arc) {
      const f = v * (1 - v);
      vals[0] += (b[2] - a[2]) * 0.21 * f;
      vals[1] -= Math.abs(b[1] - a[1]) * 0.28 * f;
    }
    return vals;
  }
  function block(fn, opacity = 1) {
    if (opacity <= 0) return;
    c.save();
    c.globalAlpha *= sat(opacity);
    fn();
    c.restore();
  }
  function box(x, y, w, h, r, col, stroke, sw = 1) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (col) {
      c.fillStyle = col;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = sw;
      c.stroke();
    }
  }
  function circle(x, y, r, col) {
    c.beginPath();
    c.arc(x, y, r, 0, PI * 2);
    if (col) {
      c.fillStyle = col;
      c.fill();
    }
  }
  function line(x1, y1, x2, y2, col, w) {
    c.beginPath();
    c.strokeStyle = col;
    c.lineWidth = w;
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }
  function label(str, x, y, sz, col = white, font = 'Title', tracking = 0, limit = Infinity) {
    c.fillStyle = col;
    c.font = sz + 'px ' + font;
    c.letterSpacing = tracking + 'px';
    const w = c.measureText(str).width;
    if (w > limit) {
      const k = limit / w;
      c.font = sz * k + 'px ' + font;
      c.letterSpacing = tracking * k + 'px';
    }
    c.fillText(str, x, y);
    return c.measureText(str).width;
  }
  function shadow(blur = 42, dy = 20, color = '#00000059') {
    c.shadowBlur = blur;
    c.shadowColor = color;
    c.shadowOffsetY = dy;
  }
  function radial(x, y, r, col) {
    let g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, col.slice(0, 7) + '00');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  }
  function backdrop(s) {
    const [a, b, d] = s.colors;
    c.fillStyle = a;
    c.fillRect(0, 0, W, H);
    radial(1660, 70, 1200, b);
    radial(700, 1270, 970, d);
    radial(40, -330, 910, b + '7c');
    block(() => {
      c.translate(1170, 515);
      c.rotate(-0.4);
      for (let k = 0; k < 29; k++) {
        c.beginPath();
        c.ellipse(80, -20, 800 + 16 * k, 438 + 11 * k, k * 0.005, 0, PI * 2);
        c.lineWidth = 1.45;
        c.strokeStyle = s.accent;
        c.globalAlpha = 0.16 * (1 - k / 29) ** 1.5;
        c.stroke();
      }
    });
    const pix = c.getImageData(0, 0, W, H);
    let seed = 1379;
    for (let k = 0; k < pix.data.length; k += 4) {
      seed = (seed * 16807) % 2147483647;
      const d = Math.round((seed / 2147483647) * 6 - 3);
      for (let j = 0; j < 3; j++) pix.data[k + j] += d;
    }
    c.putImageData(pix, 0, 0);
    const bg = createCanvas(W, H);
    bg.getContext('2d').drawImage(frame, 0, 0);
    return bg;
  }
  function glyph(s, x, y, sz) {
    block(() => {
      c.translate(x, y);
      c.scale(sz / 48, sz / 48);
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = s.accent;
      c.lineWidth = 3.35;
      if (s.icon === 'layers') {
        c.stroke(new Path2D('M2 14L24 3L46 14L24 25Z M3 24L24 35L45 24 M3 34L24 45L45 34'));
      } else if (s.icon === 'leaf') {
        c.stroke(
          new Path2D('M6 35C-1 6 27 15 42 3C47 25 36 47 13 39 M3 45L30 19 M19 29L19 20 M19 29L29 29')
        );
      } else if (s.icon === 'calendar') {
        box(4, 8, 40, 35, 7, null, s.accent, 3.35);
        c.stroke(new Path2D('M14 3V13 M34 3V13 M4 19H44 M16 30L22 35L33 25'));
      } else {
        box(10, 2, 28, 44, 6, null, s.accent, 3.35);
        line(21, 39, 27, 39, s.accent, 3);
      }
    });
  }
  function mouse(x, y, angle, t, clicks, opacity) {
    const dt = t - (clicks.findLast((k) => k <= t + 0.085) ?? -10);
    block(() => {
      c.translate(x, y);
      if (dt > 0 && dt < 0.52)
        block(
          () => {
            circle(0, 0, 13 + 49 * (1 - (1 - dt / 0.52) ** 2), '#45dfcf32');
            c.lineWidth = 3.8;
            c.strokeStyle = '#11baa9';
            c.stroke();
          },
          1 - ramp(dt, 0.035, 0.52)
        );
      c.rotate(angle - 0.07);
      const scale = 1 - 0.21 * pulse(dt, 0.081);
      c.scale(scale, scale);
      const p = new Path2D(
        'M0 2Q0 -2 3 0L32 26Q35 30 30 30L19 30L25.6 44Q27 47 23 49L18 51Q16 52 14 48L8 34L1 42Q-2 45 -2 39Z'
      );
      block(() => {
        shadow(10, 4, '#04081475');
        c.lineJoin = 'round';
        c.lineWidth = 5;
        c.strokeStyle = white;
        c.stroke(p);
      });
      c.fillStyle = '#111626';
      c.fill(p);
    }, opacity);
  }

  const bg = backdrop(plan);
  const accent = plan.accent;
  const phone = plan.layout === 'phone';

  function progress(t, x, y, w) {
    const n = plan.shots.length,
      gap = min(12, w / (3 * n)),
      size = (w + gap) / n - gap;
    for (const [i, shot] of plan.shots.entries()) {
      const done = sat((t * plan.fps - shot.start) / shot.frames),
        left = x + i * (size + gap);
      box(left, y, size, 7, 3.5, '#ffffff3b');
      if (done * size > 1) box(left, y, size * done, 7, 3.5, accent);
    }
  }

  function heading(t, p) {
    block(() => {
      if (phone) {
        glyph(plan, 128, 106, 56);
        label(plan.title, 208, 155, 52, white, 'Title', -1.75, 727);
        progress(t, 130, 202, 554);
        return;
      }
      glyph(plan, 65, 35, 47);
      const len = label(plan.title, 134, 74, 45, white, 'Title', -1.6, 510);
      line(169 + len, 38, 169 + len, 80, '#ffffff55', 2);
      for (const shot of plan.shots) {
        const secs = t - shot.start / plan.fps;
        const incoming = shot.start ? e(secs, -0.06, 0.43) : 1;
        const outgoing = ramp(secs, shot.seconds - 0.31, shot.seconds + 0.01);
        block(
          () =>
            label(
              shot.label,
              204 + len,
              72 + 18 * (1 - incoming) - 15 * outgoing,
              36,
              white,
              'Body',
              -0.6,
              1180 - len
            ),
          incoming * (1 - outgoing)
        );
      }
      progress(t, 1475, 56, 375);
    }, p);
  }

  function coverCopy(p, t, end) {
    block(
      () => {
        c.translate(116 - 115 * p, -5 * Math.sin(0.69 * t) * (1 - end));
        glyph(plan, 6, 310, 105);
        label(plan.title, 0, 586, 139, white, 'Title', -4.4, 742);
        label(plan.subtitle, 4, 674, 51, accent, 'Body', -1.15, 727);
      },
      1 - ramp(p, 0, 0.29)
    );
  }

  function desktop({ t, local, shot, image, previous, first, p, end, slide }) {
    const ratio = image.width / image.height;
    const height = min(890, 1760 / ratio),
      width = height * ratio;
    const x = mix(916, (W - width) / 2, p),
      y = mix(169 - 13 * Math.sin(t * 1.74) * (1 - end), 113 + (904 - height) / 2, p);
    block(() => {
      c.translate(x, y);
      c.rotate(-0.035 * (1 - p));
      c.scale(0.94 + 0.06 * p, 0.94 + 0.06 * p);
      block(() => {
        shadow(44, 22);
        box(-8, -8, width + 16, height + 16, 34, '#ffffff25', '#ffffff52', 1.7);
      });
      box(0, 0, width, height, 27, '#111925');
      c.clip();
      function screen(img, meta, sec, intensity = 1) {
        const [zoom, fx, fy] = meta.camera?.length ? at(meta.camera, sec) : [1, 0.5, 0.5];
        const z = mix(1, zoom, intensity);
        const dx = -min(z - 1, max(0, z * fx - 0.5)) * width;
        const dy = -min(z - 1, max(0, z * fy - 0.5)) * height;
        c.drawImage(img, dx, dy, width * z, height * z);
        if (meta.pointer?.length) {
          const keys = meta.pointer.map(([time, x, y]) => [time, x, y]);
          const [px, py] = at(keys, sec, true);
          const v = at(keys, sec + 0.026, true)[0] - px;
          const clicks = meta.pointer.filter((k) => k[3] === 'click').map((k) => k[0]);
          mouse(dx + px * width * z, dy + py * height * z, v * 9, sec, clicks, p);
        }
      }
      if (previous && slide < 1) screen(previous.image, previous.shot, previous.shot.seconds);
      block(() => {
        c.translate(width * (1 - slide), 0);
        box(0, 0, width, height, 0);
        c.clip();
        screen(image, shot, local, p);
      });
      if (end > 0) {
        const rx = width * (1 - ramp(end, 0.08, 0.84));
        shadow(30, 0);
        c.drawImage(first, rx, 0, width, height);
      }
    });
  }

  function mobile({ t, local, shot, image, previous, first, p, end, slide }) {
    const bob = (frequency) => Math.sin(frequency * t) * (1 - end);
    const h = 956 + 14 * bob(1.25),
      w = (h * image.width) / image.height;
    block(() => {
      c.translate(mix(1358, 1412, p) + 9 * bob(1.36), 540 + 6 * bob(1.68));
      c.rotate(0.102 * (1 - p) + 0.009 * bob(1.4));
      c.translate(-w / 2, -h / 2);
      const edge = c.createLinearGradient(0, 0, w, h);
      ['#637f8e', '#defdff', '#4b6774', '#233846', '#9abac7', '#405a6e'].forEach((v, i) =>
        edge.addColorStop(i / 5, v)
      );
      block(() => {
        shadow(65, 24);
        box(-15, -15, w + 30, h + 30, 62, '#040a12');
      });
      box(-19, 142, 7, 102, 3, edge);
      box(w + 12, 202, 7, 131, 3, edge);
      box(-15, -15, w + 30, h + 30, 62, edge);
      box(-11, -11, w + 22, h + 22, 59, '#030b14', '#d6f0ff66', 1.2);
      box(0, 0, w, h, 48, '#f7f8f8');
      c.clip();
      if (previous && slide < 1) c.drawImage(previous.image, 0, 0, w, h);
      c.drawImage(image, w * (1 - slide), 0, w, h);
      if (end > 0) c.drawImage(first, -w * (1 - ramp(end, 0.06, 0.88)), 0, w, h);
      for (const [time, x, y, action] of shot.pointer || []) {
        if (action !== 'click') continue;
        const dt = local - time;
        block(
          () => {
            const v = ramp(dt, -0.1, 0.28);
            circle(x * w, y * h, 18 + v * 30, '#23dbbc60');
            c.lineWidth = 3;
            c.strokeStyle = '#0ba087';
            c.stroke();
            circle(x * w, y * h, 9 * (1 - v), '#075349');
          },
          ramp(dt, -0.24, -0.04) * (1 - ramp(dt, 0, 0.28))
        );
      }
    });
    const opacity = p * ramp(local, 0, 0.55) * (1 - ramp(local, shot.seconds - 0.36, shot.seconds));
    block(() => {
      const x = 128;
      c.translate(0, 25 * (1 - opacity));
      if (!shot.detail) {
        label(shot.label, x, 551, 86, white, 'Title', -2.2, 829);
        return;
      }
      const [sx, sy, sw, sh] = shot.detail.map((v, i) => v * (i % 2 ? image.height : image.width));
      const dw = min(817, (540 * sw) / sh),
        dh = (dw * sh) / sw,
        y = 643 - dh / 2;
      label(shot.label, x, y - 62, 86, white, 'Title', -2.2, 856);
      block(() => {
        shadow(48, 21);
        box(x - 9, y - 9, dw + 18, dh + 18, 43, '#ffffff23', '#ccfff955', 2);
      });
      box(x, y, dw, dh, 35);
      c.clip();
      c.drawImage(image, sx, sy, sw, sh, x, y, dw, dh);
    }, opacity);
  }

  return function draw(inputs) {
    const { t, local, shot } = inputs;
    const last = plan.shots.at(-1),
      first = plan.shots[0];
    const intro = min(2.25, first.seconds * 0.66),
      outro = min(1.39, last.seconds * 0.59);
    const end = e(t, plan.seconds - outro, plan.seconds - 1 / plan.fps);
    const p = e(t, intro * 0.44, intro) * (1 - end);
    const slide =
      !inputs.previous || shot.transition === 'cut' ? 1 : e(local, 0, min(0.61, shot.seconds * 0.46));
    c.drawImage(bg, 0, 0);
    heading(t, p);
    coverCopy(p, t, end);
    (phone ? mobile : desktop)({ ...inputs, p, end, slide });
    return frame;
  };
}
