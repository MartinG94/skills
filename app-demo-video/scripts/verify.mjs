import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { strict as assert } from 'node:assert';

async function inspectMotion(ffmpeg, file, fps) {
  const proc = spawn(
    ffmpeg,
    [
      '-v',
      'error',
      '-xerror',
      '-i',
      file,
      '-vf',
      'scale=192:108:flags=area',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      'pipe:1'
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] }
  );
  const done = once(proc, 'close');
  const size = 192 * 108;
  let pending = Buffer.alloc(0),
    first,
    last,
    count = 0,
    still = 0,
    longest = 0,
    at = 0;
  for await (const data of proc.stdout) {
    pending = Buffer.concat([pending, data]);
    while (pending.length >= size) {
      const next = pending.subarray(0, size);
      first ??= Buffer.from(next);
      if (last) {
        let diff = 0;
        for (let i = 0; i < size; i++) diff += Math.abs(last[i] - next[i]);
        still = diff / size < 0.025 ? still + 1 : 0;
        if (still > longest) {
          longest = still;
          at = count - still;
        }
      }
      last = next;
      pending = pending.subarray(size);
      count++;
    }
  }
  if ((await done)[0] !== 0 || pending.length) throw Error('Falló la decodificación de ' + file);
  if (longest > fps * 1.2)
    console.warn(
      'Revisá la pausa visual desde',
      (at / fps).toFixed(2),
      's durante',
      (longest / fps).toFixed(2),
      's.'
    );
  if (first && last) {
    let difference = 0;
    for (let i = 0; i < size; i++) difference += Math.abs(first[i] - last[i]);
    if (difference / size > 2.5) console.warn('Revisá el empalme entre el último cuadro y el primero.');
  }
  return count;
}

export async function verify({ dir, plan, out, ffmpeg, ffprobe, req }) {
  const base = path.join(out, plan.slug);
  const poster = await req('sharp')(base + '.webp').metadata();
  assert.equal(poster.format, 'webp');
  assert.equal(poster.width, 1440);
  assert.equal(poster.height, 810);
  let originalSize;
  for (const [suffix, width] of [
    ['.mp4', 1920],
    ['-preview.mp4', 960]
  ]) {
    const file = base + suffix;
    const result = execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', file], {
      windowsHide: true,
      encoding: 'utf8'
    });
    const { streams } = JSON.parse(result);
    assert.equal(streams.length, 1, 'Se esperaba un único flujo sin audio.');
    const stream = streams[0];
    assert.equal(stream.codec_name, 'h264');
    assert.equal(stream.pix_fmt, 'yuv420p');
    assert.equal(stream.width, width);
    assert.equal(stream.height, (width * 9) / 16);
    for (const field of ['avg_frame_rate', 'r_frame_rate']) {
      const [num, den] = stream[field].split('/').map(Number);
      assert.equal(num / den, plan.fps, 'Frecuencia de cuadros inesperada.');
    }
    assert.ok(Math.abs(Number(stream.duration) - plan.seconds) < 1 / plan.fps, 'Duración inesperada.');
    const fd = fs.openSync(file, 'r');
    const header = Buffer.alloc(4096);
    try {
      fs.readSync(fd, header);
    } finally {
      fs.closeSync(fd);
    }
    assert.ok(
      header.includes('moov') &&
        (!header.includes('mdat') || header.indexOf('moov') < header.indexOf('mdat')),
      'Falta faststart.'
    );
    assert.equal(
      await inspectMotion(ffmpeg, file, plan.fps),
      plan.frames,
      'Cantidad de cuadros inesperada.'
    );
    const bytes = fs.statSync(file).size;
    if (originalSize && bytes >= originalSize)
      console.warn('La vista previa pesa tanto como el original. Revisá el CRF.');
    originalSize ??= bytes;
    console.log(
      path.relative(dir, file),
      width + '×' + stream.height,
      plan.fps + ' fps',
      plan.seconds.toFixed(2) + ' s',
      (bytes / 1e6).toFixed(2) + ' MB'
    );
  }
}
