import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { imagePath } from './plan.mjs';
import { compositor } from './art.mjs';

function encoding(crf) {
  return [
    '-an',
    '-map_metadata',
    '-1',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-threads',
    '5',
    '-preset',
    'medium',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    String(crf),
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-movflags',
    '+faststart'
  ];
}

async function encode({ plan, ffmpeg }, frames, target) {
  const args = [
    '-v',
    'error',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    '1920x1080',
    '-framerate',
    String(plan.fps),
    '-i',
    'pipe:0',
    '-vf',
    'scale=out_color_matrix=bt709,format=yuv420p',
    ...encoding(22),
    '-g',
    String(plan.fps * 3),
    '-y',
    target + '.mp4'
  ];
  const child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] });
  const finished = once(child, 'close');
  try {
    const [[code]] = await Promise.all([
      finished,
      pipeline(Readable.from(frames, { highWaterMark: 1 }), child.stdin)
    ]);
    if (code !== 0) throw Error('FFmpeg no pudo codificar el original.');
  } finally {
    if (child.exitCode === null) child.kill();
  }
  execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-i',
      target + '.mp4',
      '-vf',
      'scale=960:540:flags=lanczos',
      ...encoding(24),
      '-g',
      String(plan.fps * 3),
      '-y',
      target + '-preview.mp4'
    ],
    { windowsHide: true }
  );
}

export async function render(tools, proofOnly) {
  const { req, dir, plan, out } = tools;
  const { loadImage } = req('@napi-rs/canvas');
  const sharp = req('sharp');
  const base = path.join(out, plan.slug);
  const draw = compositor(tools);
  const cache = new Map();
  let ratio;
  async function load(shot, n = 0) {
    const file = imagePath(dir, shot, n);
    if (!cache.has(file)) {
      if (!fs.existsSync(file)) throw Error('Falta la captura ' + file);
      const image = await loadImage(file);
      ratio ??= image.width / image.height;
      if (Math.abs(ratio - image.width / image.height) > 0.002)
        throw Error('Usá el mismo encuadre en todas las tomas. Revisá ' + file);
      if ((plan.layout === 'phone' && ratio > 0.8) || (plan.layout === 'desktop' && ratio < 1))
        throw Error('El formato no coincide con las imágenes.');
      cache.set(file, image);
      if (cache.size > 6) cache.delete(cache.keys().next().value);
    }
    return cache.get(file);
  }
  const first = await load(plan.shots[0]);
  async function frame(n) {
    const index = plan.shots.findLastIndex((s) => s.start <= n);
    const shot = plan.shots[index],
      prev = plan.shots[index - 1],
      local = n - shot.start;
    const previous =
      prev && local < plan.fps * 0.62 && shot.transition !== 'cut'
        ? { shot: prev, image: await load(prev, prev.frames - 1) }
        : null;
    return draw({
      first,
      previous,
      shot,
      image: await load(shot, local),
      t: n / plan.fps,
      local: local / plan.fps
    });
  }
  const samples = [0, ...plan.shots.map((s) => s.start + Math.floor(s.frames * 0.58))];
  const stills = [];
  for (const [i, n] of samples.entries()) {
    const png = (await frame(n)).toBuffer('image/png');
    const input = await sharp(png).resize(640).png().toBuffer();
    stills.push({ input, left: (i % 2) * 640, top: Math.floor(i / 2) * 360 });
    if (n === 0)
      await sharp(png)
        .resize(1440)
        .webp({ quality: 90 })
        .toFile(base + '.webp');
  }
  await sharp({
    create: { width: 1280, height: Math.ceil(samples.length / 2) * 360, channels: 3, background: '#081523' }
  })
    .composite(stills)
    .png()
    .toFile(base + '-proof.png');
  console.log('Hoja de revisión', base + '-proof.png');
  if (proofOnly) return;

  async function* pixels() {
    for (let n = 0; n < plan.frames; n++) {
      const img = await frame(n);
      // Copia antes de volver a pintar. El codificador consume los bytes en otro proceso.
      yield Buffer.from(img.data());
    }
  }
  await encode(tools, pixels(), base);
}
