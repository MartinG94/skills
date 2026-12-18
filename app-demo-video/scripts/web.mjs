import fs from 'node:fs';
import path from 'node:path';
import { imagePath } from './plan.mjs';

const origin = 'https://demo.invalid';

export function browserOptions(chromium) {
  const binary = process.env.CHROME_PATH;
  const opts = binary
    ? { executablePath: binary }
    : fs.existsSync(chromium.executablePath())
      ? {}
      : { channel: 'chrome' };
  return {
    ...opts,
    headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--disable-background-networking']
  };
}

async function action(page, step) {
  if (step.click) return page.locator(step.click).click();
  if (step.fill) return page.locator(step.fill).fill(step.text);
  if (step.press) return page.keyboard.press(step.press);
  if (step.waitFor) return page.locator(step.waitFor).waitFor();
  if (step.scrollTo)
    return page
      .locator(step.scrollTo)
      .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  if (Number.isInteger(step.waitMs) && step.waitMs >= 0) return page.waitForTimeout(step.waitMs);
  throw Error('Acción web no reconocida.');
}

// Origen sintético. Sólo se sirven archivos del build elegido y respuestas locales.
async function mount(page, root, req, config) {
  const three = path.dirname(req.resolve('three'));
  const files = new Map(
    ['three.module.js', 'three.core.js'].map((n) => ['/vendor/' + n, path.join(three, n)])
  );
  await page.context().routeWebSocket('**/*', (socket) => socket.close());
  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const key = url.pathname;
    if (Object.hasOwn(config.mocks || {}, key)) return route.fulfill({ json: config.mocks[key] });
    if (request.method() !== 'GET') return route.abort();
    if (files.has(key)) return route.fulfill({ path: files.get(key), contentType: 'text/javascript' });
    let decoded;
    try {
      decoded = decodeURIComponent(key);
    } catch {
      return route.fulfill({ status: 400, body: '' });
    }
    if (decoded.includes('\0')) return route.abort();
    let file = path.resolve(root, '.' + decoded);
    if (file === root || (config.spa && request.isNavigationRequest() && !fs.existsSync(file))) {
      file = path.join(root, 'index.html');
    }
    if (
      !file.startsWith(root + path.sep) ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile() ||
      !fs.realpathSync(file).startsWith(root + path.sep)
    )
      return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ path: file });
  });
}

export async function capture({ dir, plan, req }) {
  const config = plan.capture;
  const root = fs.realpathSync(path.join(dir, 'web'));
  const { chromium } = req('playwright');
  const [width, height] = config.viewport ?? [1440, 810];
  const browser = await chromium.launch(browserOptions(chromium));
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: config.scale ?? 1.5,
      serviceWorkers: 'block',
      locale: 'es-AR',
      timezoneId: 'America/Argentina/Buenos_Aires',
      colorScheme: config.theme ?? 'dark',
      reducedMotion: 'reduce'
    });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.name));
    await mount(page, root, req, config);
    const entry = new URL(config.entry || '/', origin);
    if (entry.origin !== origin) throw Error('entry debe ser una ruta local dentro de web/.');
    await page.goto(entry.href, { waitUntil: 'load' });
    if (config.ready) await page.locator(config.ready).waitFor();
    for (const shot of plan.shots) {
      for (const step of shot.steps || []) await action(page, step);
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      const frames = shot.sequence ? shot.frames : 1;
      fs.mkdirSync(path.dirname(imagePath(dir, shot)), { recursive: true });
      for (let i = 0; i < frames; i++) {
        if (shot.sequence) {
          await page.evaluate(
            async (args) => {
              if (typeof window.renderDemoFrame !== 'function')
                throw Error('Falta window.renderDemoFrame en la aplicación de prueba.');
              await window.renderDemoFrame(args);
            },
            {
              id: shot.id,
              frame: i,
              time: i / plan.fps,
              fps: plan.fps,
              globalTime: (shot.start + i) / plan.fps
            }
          );
        }
        if (errors.length) throw Error('Excepción de la aplicación en ' + shot.id + ' · ' + errors[0]);
        await page.screenshot({
          path: imagePath(dir, shot, i),
          animations: 'disabled',
          caret: 'hide',
          timeout: 15000
        });
      }
      console.log(shot.id, '· capturas', frames);
    }
  } finally {
    await browser.close();
  }
}
