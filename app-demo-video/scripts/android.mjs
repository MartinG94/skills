import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { imagePath } from './plan.mjs';

export function checkSdk(config) {
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(os.homedir(), 'AppData/Local/Android/Sdk');
  const exe = process.platform === 'win32' ? '.exe' : '';
  const emulator = path.join(sdk, 'emulator', 'emulator' + exe);
  const adb = path.join(sdk, 'platform-tools', 'adb' + exe);
  const image = config.systemImage;
  if (!/^android-[0-9.]+\/[a-zA-Z0-9_]+\/(x86_64|arm64-v8a)$/.test(image)) {
    throw Error('Indicá systemImage según el SDK instalado.');
  }
  for (const item of [emulator, adb, path.join(sdk, 'system-images', image, 'system.img')]) {
    if (!fs.existsSync(item)) throw Error('No se encontró ' + item);
  }
  console.log('SDK de Android disponible ·', image);
  return { emulator, adb, sdk, image };
}

async function interact(adb, step) {
  if (Number.isInteger(step.waitMs) && step.waitMs >= 0) return sleep(step.waitMs);
  const points = step.tap || step.swipe;
  if (
    !Array.isArray(points) ||
    points.length !== (step.tap ? 2 : 4) ||
    !points.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  ) {
    throw Error('Usá tap [x,y] o swipe [x1,y1,x2,y2] con coordenadas entre 0 y 1.');
  }
  adb(
    'shell',
    'input',
    step.tap ? 'tap' : 'swipe',
    ...points.map((v, i) => String(Math.round(v * (i % 2 ? 1559 : 719))))
  );
  await sleep(450);
}

export async function capture({ plan, dir }) {
  const config = plan.capture;
  const { sdk, image, emulator, adb: bin } = checkSdk(config);
  const port = config.port ?? 5584;
  if (!Number.isInteger(port) || port < 5554 || port > 5682 || port % 2)
    throw Error('Puerto de emulador inválido.');
  const device = 'emulator-' + port;
  const apk = path.resolve(dir, config.apk);
  if (!fs.existsSync(apk) || !apk.toLowerCase().endsWith('.apk')) throw Error('Falta el APK de prueba.');
  if (!/^[a-zA-Z][\w.]*\/[.\w]+$/.test(config.activity)) throw Error('Componente de inicio inválido.');
  const root = fs.realpathSync(dir);
  const name = 'Demo' + randomBytes(5).toString('hex');
  const home = fs.mkdtempSync(path.join(root, '.avd-'));
  const avd = path.join(home, name + '.avd');
  const env = {
    ...process.env,
    ANDROID_HOME: sdk,
    ANDROID_SDK_ROOT: sdk,
    ANDROID_AVD_HOME: home,
    ANDROID_USER_HOME: home,
    ANDROID_EMULATOR_HOME: home
  };
  const run = (...args) =>
    execFileSync(bin, args, {
      env,
      windowsHide: true,
      timeout: 65000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  const adb = (...args) => run('-s', device, ...args);
  function ours() {
    try {
      return (
        adb('emu', 'avd', 'name')
          .toString()
          .split(/[\r\n]/)[0]
          .trim() === name
      );
    } catch {
      return false;
    }
  }
  let proc;
  try {
    if (run('devices').toString().includes(device))
      throw Error('El puerto está ocupado. Elegí otro puerto par.');
    const [api, tag, abi] = image.split('/');
    fs.mkdirSync(avd);
    fs.writeFileSync(
      path.join(home, name + '.ini'),
      'avd.ini.encoding=UTF-8\npath=' + avd + '\ntarget=' + api + '\n'
    );
    fs.writeFileSync(
      path.join(avd, 'config.ini'),
      [
        'AvdId=' + name,
        'avd.ini.displayname=' + name,
        'abi.type=' + abi,
        'tag.id=' + tag,
        'hw.cpu.arch=' + (abi === 'arm64-v8a' ? 'arm64' : abi),
        'image.sysdir.1=' + path.join('system-images', image) + path.sep,
        'hw.cpu.ncore=4',
        'hw.ramSize=2560',
        'hw.lcd.width=720',
        'hw.lcd.height=1560',
        'hw.lcd.density=320',
        'hw.gpu.enabled=yes',
        'hw.keyboard=yes',
        'hw.audioInput=no',
        'hw.camera.back=none',
        'hw.camera.front=none',
        'hw.mainKeys=no',
        'disk.dataPartition.size=6G',
        'skin.dynamic=yes',
        'showDeviceFrame=no',
        'fastboot.forceColdBoot=yes',
        ''
      ].join('\n')
    );
    if (
      !execFileSync(emulator, ['-list-avds'], { env, windowsHide: true, encoding: 'utf8' })
        .split(/\s+/)
        .includes(name)
    )
      throw Error('El SDK no reconoce el perfil temporal.');
    proc = spawn(
      emulator,
      [
        '-avd',
        name,
        '-port',
        String(port),
        '-no-window',
        '-no-audio',
        '-no-snapshot',
        '-no-boot-anim',
        '-no-metrics',
        '-gpu',
        'swiftshader_indirect',
        '-dns-server',
        '127.0.0.1'
      ],
      { env, windowsHide: true, stdio: 'ignore' }
    );
    let failure;
    proc.once('error', (err) => {
      failure = err;
    });
    console.log('Emulador temporal', name, device);
    const deadline = Date.now() + 240000;
    while (true) {
      await sleep(2000);
      if (failure) throw failure;
      if (proc.exitCode)
        throw Error('El emulador terminó antes del arranque. Verificá la imagen y la aceleración.');
      if (Date.now() > deadline) throw Error('El emulador no completó el arranque en cuatro minutos.');
      if (ours()) {
        try {
          if (adb('shell', 'getprop', 'sys.boot_completed').toString().trim() === '1') break;
        } catch {
          /* ADB todavía está arrancando. */
        }
      }
    }
    if (!ours()) throw Error('No se pudo identificar el emulador de prueba.');
    adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
    adb('shell', 'input', 'keyevent', '82');
    adb('install', apk);
    adb('shell', 'am', 'start', '-W', '-n', config.activity);
    await sleep(2300);
    for (const shot of plan.shots) {
      if (!ours()) throw Error('Cambió el emulador.');
      for (const step of shot.steps || []) await interact(adb, step);
      await sleep(750);
      const png = adb('exec-out', 'screencap', '-p');
      if (png.toString('ascii', 1, 4) !== 'PNG') throw Error('No se recibió una imagen PNG.');
      fs.writeFileSync(imagePath(root, shot), png);
      console.log('Captura', shot.id);
    }
  } finally {
    if (proc && ours()) {
      adb('emu', 'kill');
      for (let n = 0; n < 20 && run('devices').toString().includes(device); n++) await sleep(500);
      await sleep(1200);
    }
    if (proc) proc.unref();
    const real = fs.realpathSync(home);
    if (
      real === home &&
      path.dirname(real) === root &&
      path.basename(real).startsWith('.avd-') &&
      (!proc || !run('devices').toString().includes(device))
    ) {
      fs.rmSync(real, { recursive: true, maxRetries: 3, retryDelay: 500 });
    } else {
      console.warn('Revisá el emulador y la carpeta temporal', home);
    }
  }
}
