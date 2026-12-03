import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, preview } from 'vite';
import { UPGRADES } from '../src/content';
import { type CampaignDrive, upgradePriority } from './qa-drive';

const viewport = { width: 800, height: 500 };
const timeout = 5_000;

async function checkText(page: Page, selector: string, text: string) {
  await page
    .locator(selector)
    .and(page.getByText(text, { exact: true }))
    .waitFor();
}

async function checkPlacement(page: Page) {
  await page.keyboard.press('3');
  // Center of the first paving tile east of the main crossroads in this viewport.
  const tile = { x: 452, y: 258 };
  await page.mouse.move(tile.x, tile.y);
  await page.locator('#build-tools[data-placement="ready"]').waitFor();
  await page.mouse.click(tile.x, tile.y);
  await checkText(page, '#civic-points', '18');
}

async function walkToTap(page: Page) {
  await page.keyboard.down('a');
  await checkText(page, '#interaction-label', 'Ask a Clanker');
  await page.keyboard.up('a');

  await page.keyboard.press('e');
  await page.locator('#helper').waitFor();
  await page.getByRole('button', { name: 'Why is my water gone?' }).click();
  await page.locator('#answer').filter({ hasText: 'Hold E beside an active blue tap' }).waitFor();
  await page.getByRole('button', { name: 'Back to the street' }).click();
  await page.locator('#helper').waitFor({ state: 'hidden' });

  await page.keyboard.down('a');
  await page.keyboard.down('w');
  await checkText(page, '#interaction-label', 'Tank full');
  await page.keyboard.up('a');
  await page.keyboard.up('w');
}

async function checkHose(page: Page) {
  await page.getByRole('button', { name: 'End prep' }).click();
  await checkText(page, '#phase-name', 'Defense');
  await page.mouse.move(405, 190);
  await page.mouse.down();
  await page.waitForFunction(
    () => document.querySelector<HTMLProgressElement>('#water-meter')!.value <= 95,
  );
  await page.mouse.up();

  await checkText(page, '#interaction-label', 'Hold E to refill');
  await page.keyboard.down('e');
  await page.waitForFunction(
    () => document.querySelector<HTMLProgressElement>('#water-meter')!.value === 100,
  );
  await page.keyboard.up('e');
}

async function checkFreshShift(page: Page) {
  await checkText(page, '#phase-name', 'Preparation');
  await checkText(page, '#wave-number', 'Wave 1');
  await checkText(page, '#civic-points', '36');
  await page.waitForFunction(() =>
    ['#water-meter', '#health-meter'].every((selector) => {
      const meter = document.querySelector<HTMLProgressElement>(selector)!;
      return meter.value === 100 && meter.max === 100;
    }),
  );
}

async function smoke(page: Page, url: string) {
  await page.goto(url);
  const borough = page.locator('#start-bonglandia');
  await borough.waitFor();
  assert(await borough.isDisabled(), 'Bonglandia should be locked on a fresh profile');
  const start = page.getByRole('button', { name: /Short shift/ });
  await start.click();
  await checkText(page, '#phase-name', 'Preparation');
  await checkText(page, '#civic-points', '36');
  await checkPlacement(page);
  console.log('PASS browser: boot and pointer placement');

  await walkToTap(page);
  await checkHose(page);
  console.log('PASS browser: movement, Clanker, hose, and refill');

  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Shift paused' }).waitFor();
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await checkFreshShift(page);
  console.log('PASS browser: pause and restart');
}

async function checkBorough(page: Page, url: string) {
  await page.locator('#bonglandia-start').click();
  await checkText(page, '#bonglandia-quota', '0 / 4');
  await page.keyboard.down('e');
  try {
    await checkText(page, '#bonglandia-quota', '1 / 4');
  } finally {
    await page.keyboard.up('e');
  }
  const firstTicket = page.locator('#bonglandia-tickets li:first-child');
  await firstTicket.and(page.locator('[data-state="complete"]')).waitFor();

  await page.keyboard.press('Escape');
  await page.locator('#bonglandia-resume').waitFor();
  await page.locator('#bonglandia-retry').click();
  await checkText(page, '#bonglandia-quota', '0 / 4');
  assert.notEqual(await firstTicket.getAttribute('data-state'), 'complete');
  await page.keyboard.press('Escape');
  await page.locator('#bonglandia-return:visible').click();
  await page.waitForURL(url);
  await page.locator('#start-short').waitFor();
}

async function setDrive(page: Page, mode: CampaignDrive) {
  await page.evaluate((next) => {
    window.dispatchEvent(new CustomEvent('qa:campaign-drive', { detail: next }));
  }, mode);
}

async function pickUpgrade(page: Page, wave: number) {
  await page
    .locator('#upgrade-caption')
    .filter({ hasText: `Wave ${wave} cleared.` })
    .waitFor();
  const choices = page.locator('#upgrade-choices button');
  const names = await choices.locator('strong').allTextContents();
  const preferred = upgradePriority.map((id) => UPGRADES[id].name).find((name) => names.includes(name));
  await choices.nth(preferred ? names.indexOf(preferred) : 0).click();
}

async function checkEarlyDefeat(page: Page) {
  await page.locator('#start-run').click();
  await checkFreshShift(page);
  await setDrive(page, 'idle');
  const summary = page.locator('#summary');
  const outcome = summary.or(page.locator('#upgrade')).filter({ visible: true });
  for (let wave = 1; wave <= 3; wave++) {
    await outcome.waitFor();
    if (await summary.isVisible()) break;
    await pickUpgrade(page, wave);
  }
  await checkText(page, '#summary-title', 'EMERGENCY EVACUATION');
  assert(Number(await page.locator('#record-waves').textContent()) < 10);
  await setDrive(page, null);
  await page.locator('#summary-restart').click();
  await checkFreshShift(page);
  await page.keyboard.press('Escape');
  await page.locator('#pause-menu').click();
  const borough = page.locator('#start-bonglandia');
  await borough.waitFor();
  assert(await borough.isDisabled(), 'Evacuation must not unlock Bonglandia');
  await page.locator('#menu-distinction').waitFor({ state: 'hidden' });
  console.log('PASS browser: early defeat and clean restart');
}

async function checkCompletion(page: Page, url: string) {
  const commendation = 'Neighbors’ Commendation · 6 residents helped';
  await page.locator('#start-short').click();
  await checkFreshShift(page);
  await setDrive(page, 'defend');
  for (let wave = 1; wave < 10; wave++) await pickUpgrade(page, wave);

  await checkText(page, '#summary-title', 'YOU HAVE BEEN EVICTED');
  await checkText(page, '#record-waves', '10');
  await checkText(page, '#record-helped', '6');
  await checkText(page, '#summary-distinction', commendation);
  await page.locator('#summary-bonglandia').waitFor();
  await setDrive(page, null);
  await page.locator('#summary-restart').click();
  await checkFreshShift(page);

  await page.reload();
  await checkText(page, '#menu-distinction', commendation);
  await page.locator('#start-bonglandia:enabled').click();
  await checkBorough(page, url);
  await page.locator('#start-bonglandia:enabled').waitFor();
  await checkText(page, '#menu-distinction', commendation);
  console.log('PASS browser: completed shift, restart, persisted distinction and secret menu entry');
}

async function checkPage(browser: Browser, check: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  page.setDefaultTimeout(timeout);
  try {
    await check(page);
    assert.deepEqual(errors, [], 'Uncaught browser errors');
  } finally {
    await page.close();
  }
}

async function checkCampaign(browser: Browser) {
  const dev = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false },
    logLevel: 'silent',
  });
  try {
    await dev.listen();
    const url = dev.resolvedUrls?.local[0];
    assert(url, 'Dev server has no local URL');
    await checkPage(browser, async (page) => {
      // Vite dev shares the exact Game module between the app and the external input driver.
      await page.route('**/src/main.ts', async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const driver = 'import { installCampaignDrive } from "/scripts/qa-drive.ts";';
        await route.fulfill({ response, body: `${driver}\ninstallCampaignDrive();\n${source}` });
      });
      await page.goto(url);
      await checkEarlyDefeat(page);
      await checkCompletion(page, url);
    });
  } finally {
    await dev.close();
  }
}

const bundled = chromium.executablePath();
const executablePath =
  process.env.CHROMIUM_PATH ||
  ((await Bun.file(bundled).exists()) ? bundled : undefined) ||
  Bun.which('chromium') ||
  Bun.which('chromium-browser') ||
  Bun.which('google-chrome') ||
  Bun.which('google-chrome-stable');
if (!executablePath)
  throw new Error(
    'Chromium not found. Run `bunx playwright-core install chromium` or set CHROMIUM_PATH.',
  );

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string', 'Preview server has no TCP address');
  const browser = await chromium.launch({
    executablePath,
    timeout,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const url = `http://127.0.0.1:${address.port}/`;
    await checkPage(browser, async (page) => {
      await smoke(page, url);
      await page.goto(new URL('?bonglandia=1', url).href);
      await checkBorough(page, url);
      assert(
        await page.locator('#start-bonglandia').isDisabled(),
        'Debug access must not unlock the menu',
      );
      console.log('PASS browser: secret debug launch, ticket, restart and return');
    });
    await checkCampaign(browser);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
