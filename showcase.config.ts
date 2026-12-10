import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SCENE_URL = 'http://127.0.0.1:4317/';
const GIF_URL = 'http://127.0.0.1:4318/';
const STATE_DIR = join(process.cwd(), '.showcase');

type AnyPage = any;
type AnyBrowser = any;
type AnyContext = any;

const token = (file: string) => readFileSync(join(STATE_DIR, file), 'utf8').trim();

async function requestSeat(page: AnyPage, name: string) {
  await page.waitForSelector('#request-name', { state: 'visible', timeout: 15000 });
  await page.fill('#request-name', name);
  await page.click('#request-form button[type="submit"]');
  await page.waitForFunction(
    () => document.querySelector('#message')?.textContent?.includes('Seat requested'),
    null,
    { timeout: 15000 },
  );
}

async function waitSeated(page: AnyPage, name: string) {
  await page.waitForFunction(
    (value) => document.querySelector('#identity')?.textContent?.includes(`Your Seat: ${value}`),
    name,
    { timeout: 15000 },
  );
}

async function openHost(browser: AnyBrowser, url: string, tokenFile: string, name: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${url}#host=${token(tokenFile)}`, { waitUntil: 'load' });
  await page.waitForFunction(
    () => document.querySelector('#host-status')?.textContent?.includes('Host controls connected'),
    null,
    { timeout: 15000 },
  );
  await page.fill('#host-name', name);
  await page.click('#rename-form button[type="submit"]');
  await waitSeated(page, name);
  return { context, page };
}

async function openPlayer(browser: AnyBrowser, url: string, name: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await requestSeat(page, name);
  return { context, page };
}

async function setupLobby(options: {
  browser: AnyBrowser;
  main: AnyPage;
  url: string;
  tokenFile: string;
  hostName: string;
  mainName: string;
  secondName: string;
}) {
  const { browser, main, url, tokenFile, hostName, mainName, secondName } = options;
  await main.addStyleTag({
    content: '#private-code, #reset-code, .private-code { display: none !important; }',
  });
  const host = await openHost(browser, url, tokenFile, hostName);
  const second = await openPlayer(browser, url, secondName);
  await requestSeat(main, mainName);

  await host.page.waitForFunction(
    () => [...document.querySelectorAll('#requests button')]
      .filter((button) => button.textContent === 'Approve').length >= 2,
    null,
    { timeout: 15000 },
  );
  for (let index = 0; index < 2; index++) {
    await host.page.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await host.page.waitForTimeout(350);
  }

  await waitSeated(main, mainName);
  await waitSeated(second.page, secondName);
  await host.page.waitForFunction(
    () => document.querySelectorAll('#seats .lobby-seat-name').length >= 3,
    null,
    { timeout: 15000 },
  );

  return { host, second, contexts: [host.context, second.context] };
}

function enabledPlanets(page: AnyPage): Promise<string[]> {
  return page.$$eval('#planets button', (buttons: any[]) =>
    buttons
      .filter((button) => !button.disabled)
      .map((button) => (button.textContent ?? '').replace('Choose ', '')),
  );
}

async function choosePlanet(page: AnyPage, wish: string) {
  const available = await enabledPlanets(page);
  if (!available.length) return false;
  const choice = available.includes(wish) ? wish : available[0];
  await page.getByRole('button', { name: `Choose ${choice}`, exact: true }).click();
  await page.waitForTimeout(300);
  return true;
}

async function driveSelectionUntil(page: AnyPage, pages: AnyPage[], wishes: Map<AnyPage, string>) {
  for (let attempt = 0; attempt < 16; attempt++) {
    let moved = false;
    for (const player of pages) {
      const available = await enabledPlanets(player);
      if (!available.length) continue;
      if (player === page) return true;
      await choosePlanet(player, wishes.get(player) ?? available[0]);
      moved = true;
      break;
    }
    if (!moved) {
      const ready = await page.evaluate(() => !document.querySelector('#hand-panel')?.hidden);
      if (ready) return false;
      await page.waitForTimeout(300);
    }
  }
  return false;
}

async function finishSelection(pages: AnyPage[], main: AnyPage, wishes: Map<AnyPage, string>) {
  for (let attempt = 0; attempt < 24; attempt++) {
    let moved = false;
    for (const player of pages) {
      const available = await enabledPlanets(player);
      if (!available.length) continue;
      await choosePlanet(player, wishes.get(player) ?? available[0]);
      moved = true;
      break;
    }
    if (!moved) break;
    await main.waitForTimeout(250);
  }
  await main.waitForFunction(() => !document.querySelector('#hand-panel')?.hidden, null, { timeout: 15000 });
}

async function isActiveTurn(page: AnyPage) {
  return page.evaluate(() => {
    const draw = [...document.querySelectorAll('#actions button')]
      .find((button: any) => button.textContent === 'Draw instead');
    const end = document.querySelector('#end-turn button');
    const survey = document.querySelector('#survey button');
    return Boolean((draw && !(draw as any).disabled) || (end && !(end as any).disabled) || survey);
  });
}

async function findActivePage(pages: AnyPage[]) {
  for (const page of pages) {
    if (await isActiveTurn(page)) {
      if (await page.locator('#leave-battle').isVisible()) await page.click('#leave-battle');
      return page;
    }
  }
  return null;
}

async function resolveSurvey(page: AnyPage) {
  const survey = page.locator('#survey button').first();
  if (await survey.isVisible().catch(() => false)) {
    await survey.click();
    await page.waitForTimeout(350);
    return true;
  }
  return false;
}

async function tryBuild(page: AnyPage) {
  await page.evaluate(() => {
    const details = document.querySelector('#build-option');
    if (details) (details as HTMLDetailsElement).open = true;
  });
  await page.waitForTimeout(150);
  const choices: string[] = await page.$$eval('#build-structure option', (options: any[]) =>
    options.filter((option) => !option.disabled && option.value).map((option) => option.value),
  );
  if (!choices.length) return false;
  const structure = choices.includes('Pulse Cannon') ? 'Pulse Cannon' : choices[0];
  await page.selectOption('#build-structure', structure);
  await page.waitForTimeout(200);
  const locations: string[] = await page.$$eval('#build-location option', (options: any[]) =>
    options.map((option) => option.value),
  );
  if (!locations.length) return false;
  await page.selectOption('#build-location', locations[0]);
  await page.waitForTimeout(200);
  const before = await page.locator('.surface-site.filled').count();
  const submit = page.locator('#build-form button[type="submit"]');
  if (!(await submit.isEnabled().catch(() => false))) return false;
  await submit.click();
  await page.waitForTimeout(600);
  const after = await page.locator('.surface-site.filled').count();
  return after > before;
}

async function drawInstead(page: AnyPage) {
  const draw = page.getByRole('button', { name: 'Draw instead', exact: true });
  if (await draw.isEnabled().catch(() => false)) {
    await draw.click();
    await page.waitForTimeout(400);
    return true;
  }
  return false;
}

async function endTurn(page: AnyPage) {
  const end = page.locator('#end-turn button');
  if (await end.isEnabled().catch(() => false)) {
    await end.click();
    await page.waitForTimeout(500);
    return true;
  }
  return false;
}

async function takeTurn(page: AnyPage) {
  await resolveSurvey(page);
  const built = await tryBuild(page);
  if (!built) await drawInstead(page);
  return endTurn(page);
}

async function playTurns(pages: AnyPage[], count: number) {
  let completed = 0;
  for (let attempt = 0; attempt < count * 4 && completed < count; attempt++) {
    const active = await findActivePage(pages);
    if (!active) {
      await pages[0].waitForTimeout(300);
      continue;
    }
    await takeTurn(active);
    completed++;
  }
  return completed;
}

async function driveUntilActive(pages: AnyPage[], target: AnyPage, limit = 20) {
  for (let attempt = 0; attempt < limit; attempt++) {
    const active = await findActivePage(pages);
    if (!active) {
      await target.waitForTimeout(300);
      continue;
    }
    if (active === target) return true;
    await takeTurn(active);
  }
  return false;
}

async function prepareMainBuild(pages: AnyPage[], main: AnyPage) {
  for (let attempt = 0; attempt < 8; attempt++) {
    await resolveSurvey(main);
    const options: string[] = await main.$$eval('#build-structure option', (items: any[]) =>
      items.filter((item) => !item.disabled && item.value).map((item) => item.value),
    );
    if (options.length) return true;
    await drawInstead(main);
    await endTurn(main);
    if (!(await driveUntilActive(pages, main))) return false;
  }
  return false;
}

const sceneWishes = new Map<AnyPage, string>();

const sceneSteps = [
  {
    run: async ({ page }: any) => {
      const browser = page.context().browser();
      const { host, second, contexts } = await setupLobby({
        browser,
        main: page,
        url: SCENE_URL,
        tokenFile: 'host-token',
        hostName: 'Ada',
        mainName: 'Mira',
        secondName: 'Nova',
      });
      sceneWishes.set(page, 'Hermes');
      sceneWishes.set(host.page, 'Endor');
      sceneWishes.set(second.page, 'Arak');
      (globalThis as any).__showcaseScene = { context: page.context(), host, second, contexts, pages: [page, host.page, second.page] };
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(500);
    },
  },
  { screenshot: '01-lobby' },
  { scroll: 380 },
  { wait: 400 },
  { screenshot: '02-crew-ready' },
  { scroll: { selector: '#join-panel' } },
  { wait: 400 },
  { screenshot: '02b-player-invitations' },
  { viewport: 'mobile' },
  { run: async ({ page }: any) => { await page.evaluate(() => window.scrollTo(0, 0)); } },
  { wait: 400 },
  { screenshot: '03-mobile-lobby' },
  { viewport: 'desktop' },
  { scroll: 380 },
  {
    run: async ({ page }: any) => {
      const host = (globalThis as any).__showcaseScene.host.page;
      await host.waitForFunction(() => {
        const start = document.querySelector('#start') as HTMLButtonElement | null;
        return Boolean(start && !start.disabled);
      }, null, { timeout: 15000 });
      await host.click('#start');
      await page.waitForFunction(
        () => !document.querySelector('#selection')?.hidden,
        null,
        { timeout: 15000 },
      );
    },
  },
  {
    run: async ({ page }: any) => {
      const scene = (globalThis as any).__showcaseScene;
      const pages: AnyPage[] = scene.pages;
      await driveSelectionUntil(page, pages, sceneWishes);
      await page.waitForTimeout(500);
    },
  },
  { screenshot: '04-planet-selection' },
  {
    run: async ({ page }: any) => {
      const scene = (globalThis as any).__showcaseScene;
      await finishSelection(scene.pages, page, sceneWishes);
      await page.addStyleTag({
        content: '.lobby-hero, #connection-panel, #seat-panel, #roster-panel, #join-panel { display: none !important; }',
      });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(600);
    },
  },
  { run: async ({ page }: any) => { await page.evaluate(() => window.scrollTo(0, 0)); } },
  { wait: 400 },
  { screenshot: '05-command-table' },
  {
    run: async ({ page }: any) => {
      await page.locator('.hand-card').first().click();
      await page.waitForFunction(() => (document.querySelector('#card-dialog') as HTMLDialogElement | null)?.open, null, { timeout: 10000 });
      await page.waitForTimeout(400);
    },
  },
  { screenshot: '06-card-detail' },
  { click: '#card-dialog-close' },
  {
    run: async ({ page }: any) => {
      const scene = (globalThis as any).__showcaseScene;
      await playTurns(scene.pages, 4);
      if (await page.locator('#leave-battle').isVisible()) await page.click('#leave-battle');
      await page.waitForTimeout(600);
    },
  },
  { scroll: { selector: '#battlefield-panel' } },
  { wait: 500 },
  { screenshot: '07-battlefield' },
  { viewport: 'mobile' },
  { scroll: { selector: '#battlefield-panel' } },
  { wait: 500 },
  { screenshot: '08-mobile-command-table' },
  { viewport: 'desktop' },
  { click: '#fleet-watch-battle' },
  { run: async ({ page }: any) => { await page.evaluate(() => window.scrollTo(0, 0)); } },
  { wait: 400 },
  { screenshot: '09-battle-view' },
  { viewport: 'mobile' },
  { run: async ({ page }: any) => { await page.evaluate(() => window.scrollTo(0, 0)); } },
  { wait: 400 },
  { screenshot: '10-mobile-battle-view' },
  { viewport: 'desktop' },
  {
    run: async () => {
      const scene = (globalThis as any).__showcaseScene;
      await Promise.all(scene.contexts.map((context: AnyContext) => context.close()));
    },
  },
];

const gifWishes = new Map<AnyPage, string>();

const config = {
  name: 'Space Wars',
  outDir: 'docs/showcase',
  server: {
    mode: 'command',
    command: 'exec node --import tsx scripts/showcase-server.ts',
    url: SCENE_URL,
  },
  context: {
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
  },
  viewports: {
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 },
  },
  mask: ['#private-code', '#reset-code', '.private-code', '#host-addresses'],
  readme: {
    title: 'Space Wars showcase',
    intro: 'Explore player invitations, the Lobby, planet selection, command table and live stellar map at desktop and mobile sizes.',
  },
  scenes: [
    {
      name: 'walkthrough',
      viewport: 'desktop',
      steps: sceneSteps,
    },
  ],
  gif: {
    name: 'space-wars.gif',
    viewport: { width: 1024, height: 640 },
    size: { width: 960, height: 600 },
    fps: 8,
    steps: [
      { goto: GIF_URL },
      {
        run: async ({ page }: any) => {
          await page.evaluate(() => {
            // Keep static holds visible to Chromium's screencast timestamps.
            const marker = document.createElement('span');
            marker.style.cssText = 'position:fixed;right:0;top:0;width:1px;height:1px;z-index:2147482999;pointer-events:none;background:#fff';
            document.body.append(marker);
            let light = false;
            setInterval(() => {
              light = !light;
              marker.style.background = light ? '#fff' : '#eee';
            }, 500);
          });
        },
      },
      { waitFor: '#request-name' },
      { caption: [1, 'Gather your crew', 'Two to four players join a shared Lobby'] },
      { wait: 1200 },
      {
        run: async ({ page }: any) => {
          const browser = page.context().browser();
          const { host, second, contexts } = await setupLobby({
            browser,
            main: page,
            url: GIF_URL,
            tokenFile: 'gif-host-token',
            hostName: 'Ada',
            mainName: 'Mira',
            secondName: 'Nova',
          });
          gifWishes.set(page, 'Hermes');
          gifWishes.set(host.page, 'Endor');
          gifWishes.set(second.page, 'Arak');
          (globalThis as any).__showcaseGif = { host, second, contexts, pages: [page, host.page, second.page] };
          await page.evaluate(() => window.scrollTo(0, 0));
        },
      },
      { scroll: { selector: '#roster-panel' } },
      { caption: [2, 'Invite your crew', 'Share a player link or scan a QR code'] },
      { scroll: { selector: '#join-panel' } },
      { wait: 2000 },
      {
        run: async ({ page }: any) => {
          const gif = (globalThis as any).__showcaseGif;
          await gif.host.page.waitForFunction(() => {
            const start = document.querySelector('#start') as HTMLButtonElement | null;
            return Boolean(start && !start.disabled);
          }, null, { timeout: 15000 });
          await gif.host.page.click('#start');
          await page.waitForFunction(() => !document.querySelector('#selection')?.hidden, null, { timeout: 15000 });
          await driveSelectionUntil(page, gif.pages, gifWishes);
        },
      },
      { caption: [3, 'Claim a planet', 'Every planet has its own advantage'] },
      { wait: 2000 },
      {
        run: async ({ page }: any) => {
          const gif = (globalThis as any).__showcaseGif;
          await finishSelection(gif.pages, page, gifWishes);
          await page.waitForTimeout(500);
        },
      },
      { caption: [4, 'Command your table', 'Build, trade and battle until one planet remains'] },
      { wait: 1500 },
      {
        run: async ({ page }: any) => {
          const gif = (globalThis as any).__showcaseGif;
          await driveUntilActive(gif.pages, page);
          await prepareMainBuild(gif.pages, page);
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(500);
        },
      },
      { click: '.hand-card' },
      { caption: [5, 'Inspect your cards', 'Explore abilities and costs before deciding'] },
      { wait: 1800 },
      { click: '#card-dialog-close' },
      { click: '#build-option summary' },
      {
        run: async ({ page }: any) => {
          await page.evaluate(() => {
            const details = document.querySelector('#build-option');
            if (details) (details as HTMLDetailsElement).open = true;
          });
          const options: string[] = await page.$$eval('#build-structure option', (items: any[]) =>
            items.filter((item) => !item.disabled && item.value).map((item) => item.value),
          );
          if (options.length) {
            const structure = options.includes('Pulse Cannon') ? 'Pulse Cannon' : options[0];
            await page.selectOption('#build-structure', structure);
          }
          await page.waitForTimeout(400);
          const locations: string[] = await page.$$eval('#build-location option', (options: any[]) =>
            options.map((option) => option.value),
          );
          if (locations.length) await page.selectOption('#build-location', locations[0]);
          await page.waitForTimeout(400);
        },
      },
      { caption: [6, 'Build, trade and strike', 'Install structures and defend your planet'] },
      { wait: 800 },
      { click: '#build-form button[type="submit"]' },
      { wait: 1200 },
      {
        run: async ({ page }: any) => {
          await page.evaluate(() => {
            const details = document.querySelector('#build-option');
            if (details) (details as HTMLDetailsElement).open = false;
          });
          await page.locator('#battlefield-panel').scrollIntoViewIfNeeded();
          await page.waitForTimeout(500);
        },
      },
      { wait: 1000 },
      { click: '#fleet-watch-battle' },
      { caption: [7, 'Explore the stellar map', 'Watch planets, defenses and battle activity'] },
      { wait: 2200 },
      { click: '#stellar-worlds .stellar-world' },
      { wait: 1000 },
      {
        run: async () => {
          const gif = (globalThis as any).__showcaseGif;
          await Promise.all(gif.contexts.map((context: AnyContext) => context.close()));
        },
      },
    ],
  },
  video: {
    enabled: true,
    name: 'space-wars.webm',
    size: { width: 1024, height: 640 },
  },
  overlay: {
    background: 'rgba(12, 20, 38, 0.94)',
    accent: '#f4b942',
    font: 'system-ui, sans-serif',
    offsetX: 28,
    offsetY: 28,
  },
};

// The showcase loader reads the module namespace, so expose the keys directly
// as well as through the conventional default export.
export const { name, outDir, server, context, viewports, mask, readme, scenes, gif, video, overlay } = config;
export default config;
