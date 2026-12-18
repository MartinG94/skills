import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { imagePath, readPlan } from './plan.mjs';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const [cmd, folder, mode = 'web'] = process.argv.slice(2);

function init(dir) {
  if (!['web', 'phone'].includes(mode)) throw Error('Elegí web o phone.');
  if (fs.existsSync(dir)) throw Error('Usá una carpeta nueva para no pisar otro trabajo.');
  fs.mkdirSync(dir, { recursive: true });
  for (const file of ['package.json', 'package-lock.json']) {
    fs.copyFileSync(path.join(assets, file), path.join(dir, file));
  }
  fs.writeFileSync(path.join(dir, '.gitignore'), '*\n');
  fs.copyFileSync(path.join(assets, mode + '.json'), path.join(dir, 'demo.json'));
  if (mode === 'web') fs.cpSync(path.join(assets, 'web'), path.join(dir, 'web'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'shots'));
  console.log('Proyecto preparado en', dir);
  console.log('Ejecutá en esa carpeta npm ci --ignore-scripts --no-audit --no-fund');
}

async function main() {
  if (!folder || !['init', 'doctor', 'capture', 'proof', 'render', 'verify', 'all'].includes(cmd)) {
    throw Error('Uso: node demo.mjs init|doctor|capture|proof|render|verify|all CARPETA [web|phone]');
  }
  const dir = path.resolve(folder);
  if (cmd === 'init') return init(dir);
  const plan = readPlan(dir);
  const req = createRequire(path.join(dir, 'package.json'));
  if (!fs.existsSync(path.join(dir, 'node_modules')))
    throw Error('Faltan las herramientas. Ejecutá npm ci en la carpeta del video.');
  const tools = {
    dir,
    req,
    plan,
    ffmpeg: process.env.FFMPEG_PATH || req('@ffmpeg-installer/ffmpeg').path,
    ffprobe: process.env.FFPROBE_PATH || req('@ffprobe-installer/ffprobe').path,
    out: path.join(dir, 'out')
  };
  const run = (...names) => cmd === 'all' || names.includes(cmd);
  if (cmd === 'doctor') {
    console.log('Node', process.version, '· Sharp', req('sharp').versions.sharp);
    req('@napi-rs/canvas').createCanvas(8, 8);
    for (const bin of [tools.ffmpeg, tools.ffprobe]) {
      console.log(execFileSync(bin, ['-version'], { encoding: 'utf8', windowsHide: true }).split('\n')[0]);
    }
    if (plan.capture.type === 'web') {
      const { browserOptions } = await import('./web.mjs');
      const { chromium } = req('playwright');
      const browser = await chromium.launch(browserOptions(chromium));
      try {
        console.log('Playwright · Chromium', browser.version(), '· Three.js', req.resolve('three'));
      } finally {
        await browser.close();
      }
    }
    if (plan.capture.type === 'android') (await import('./android.mjs')).checkSdk(plan.capture);
    return;
  }
  if (run('capture') && plan.capture.type === 'images') {
    for (const shot of plan.shots) {
      const count = shot.sequence ? shot.frames : 1;
      for (let i = 0; i < count; i++) {
        const file = imagePath(dir, shot, i);
        if (!fs.existsSync(file)) throw Error('Falta la captura ' + file);
      }
      console.log(shot.id, '· archivos encontrados', count);
    }
  } else if (run('capture')) {
    const source =
      plan.capture.type === 'android' ? await import('./android.mjs') : await import('./web.mjs');
    await source.capture(tools);
  }
  if (run('proof', 'render')) {
    fs.mkdirSync(tools.out, { recursive: true });
    await (await import('./render.mjs')).render(tools, cmd === 'proof');
  }
  if (run('verify', 'render')) await (await import('./verify.mjs')).verify(tools);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
