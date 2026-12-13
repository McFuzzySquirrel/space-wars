import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const SCENE_PORT = Number(process.env.SHOWCASE_PORT ?? 4317);
const GIF_PORT = Number(process.env.SHOWCASE_GIF_PORT ?? 4318);
const SCENE_URL = `http://127.0.0.1:${SCENE_PORT}/`;
const GIF_URL = `http://127.0.0.1:${GIF_PORT}/`;
const STATE_DIR = join(process.cwd(), '.showcase', `capture-${randomUUID()}`);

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
  await page.addStyleTag({ content: '#stellar-board [data-board-scene], #public-stellar-board [data-board-scene] { display: none !important; }' });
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
  await page.addStyleTag({ content: '#stellar-board [data-board-scene], #public-stellar-board [data-board-scene] { display: none !important; }' });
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
  const third = await openPlayer(browser, url, 'Quill');
  await requestSeat(main, mainName);

  await host.page.waitForFunction(
    () => [...document.querySelectorAll('#requests button')]
      .filter((button) => button.textContent === 'Approve').length >= 3,
    null,
    { timeout: 15000 },
  );
  for (let index = 0; index < 3; index++) {
    await host.page.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await host.page.waitForTimeout(350);
  }

  await waitSeated(main, mainName);
  await waitSeated(second.page, secondName);
  await waitSeated(third.page, 'Quill');
  await host.page.waitForFunction(
    () => document.querySelectorAll('#seats .lobby-seat-name').length >= 4,
    null,
    { timeout: 15000 },
  );

  return { host, second, third, contexts: [host.context, second.context, third.context] };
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
  if (!(await page.locator('#build-structure').isEnabled())) return false;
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

async function prepareGif(browser: AnyBrowser) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const main = await context.newPage();
  await main.goto(GIF_URL, { waitUntil: 'load' });
  await main.addStyleTag({ content: '[data-board-scene] { display: none !important; }' });
  const { host, second, third, contexts } = await setupLobby({
    browser, main, url: GIF_URL, tokenFile: 'gif-host-token',
    hostName: 'Ada', mainName: 'Mira', secondName: 'Nova',
  });
  const pages = [main, host.page, second.page, third.page];
  const wishes = new Map<AnyPage, string>([
    [main, 'Hermes'], [host.page, 'Endor'], [second.page, 'Gem'], [third.page, 'Arak'],
  ]);
  await host.page.click('#start');
  await main.waitForFunction(() => !document.querySelector('#selection')?.hidden);
  await finishSelection(pages, main, wishes);
  for (let attempt = 0; attempt < 8 && !(await isActiveTurn(main)); attempt++) {
    const active = await findActivePage(pages);
    if (!active || !(await takeTurn(active))) throw new Error('Could not prepare the recorded player Turn.');
  }
  if (!(await isActiveTurn(main))) throw new Error('The recorded player did not receive their Turn.');
  const identity = await main.evaluate(() => JSON.parse(localStorage.getItem('seat') ?? 'null'));
  if (!identity?.name || !identity?.code) throw new Error('Missing fictional showcase Seat identity.');
  (globalThis as any).__showcaseGif = { host, second, third, contexts, pages, context, identity };
}

async function openGuide(page: AnyPage) {
  await page.locator('[data-open-guide]:visible').first().click();
  await page.waitForSelector('#guide-dialog[open]');
}

async function showWorkedTurn(page: AnyPage) {
  const example = page.locator('#guide-dialog details');
  await example.locator('summary').click();
  await example.scrollIntoViewIfNeeded();
}

function printableImage(file: string, number: number) {
  const output = join(STATE_DIR, `${file}-${number}`);
  execFileSync('pdftoppm', ['-f', String(number), '-l', String(number), '-scale-to', '1000',
    '-png', '-singlefile', join(process.cwd(), 'tabletop', `${file}.pdf`), output]);
  return `data:image/png;base64,${readFileSync(`${output}.png`).toString('base64')}`;
}

async function showPrintPreview(page: AnyPage, kind: 'board' | 'cards' | 'props', motion = false) {
  const titles = {
    board: ['Bring the stars to your table', 'Full-art stellar map · four A4 tiles · print at actual size'],
    cards: ['Your planet. Your next move.', '148 illustrated cards, planet mats and a four-round teaching battle'],
    props: ['Build a world from paper', 'Rocket nets, tagged missiles, buildings and storage · flat play is supported'],
  };
  const pictures = kind === 'board'
    ? `<figure class="board">${readFileSync(join(process.cwd(), 'tabletop/stellar-board.svg'), 'utf8')}</figure>`
    : (kind === 'cards'
      ? [['cards', 1, 'Resource cards'], ['cards', 14, 'Weapons and defenses'], ['components', 1, 'Hermes planet mat']]
      : [['props', 3, 'Rockets and arrows'], ['props', 7, 'Missile target tags'],
        ['props', 9, 'Building standees'], ['props', 16, 'Deck storage']])
      .map(([file, number, label]) => `<figure><img src="${printableImage(String(file), Number(number))}" alt="${label}"><figcaption>${label}</figcaption></figure>`).join('');
  const [title, subtitle] = titles[kind];
  const content = `<style>
    #showcase-print-preview{background:#0b1424;color:#edf0e8;font:16px system-ui,sans-serif;box-sizing:border-box;
      padding:${motion ? '20px 28px 100px' : '28px 32px'};min-height:100vh}
    #showcase-print-preview h1{font-size:${motion ? 28 : 40}px;margin:0 0 8px;color:#f4b942}
    #showcase-print-preview p{margin:0 0 18px;color:#bccdd8}
    #showcase-print-preview .pieces{display:flex;justify-content:center;gap:18px}
    #showcase-print-preview figure{margin:0;text-align:center;flex:1;min-width:0}
    #showcase-print-preview img{max-width:100%;height:${motion ? 300 : 560}px;object-fit:contain}
    #showcase-print-preview figcaption{margin-top:8px}
    #showcase-print-preview svg{max-width:100%;height:${motion ? 340 : 660}px;width:auto}
    #showcase-print-preview footer{margin-top:16px;color:#aebfca;font-size:14px}
    </style><h1>${title}</h1><p>${subtitle}</p><div class="pieces">${pictures}</div>
    <footer>Actual generated printables. Papercraft nets shown, not photographs of assembled models.
    Gameplay does not require scenery or a written missile log.</footer>`;
  if (motion) {
    await page.evaluate((html: string) => {
      const preview = document.createElement('section');
      preview.id = 'showcase-print-preview';
      preview.style.cssText = 'position:fixed;inset:0;z-index:10000;overflow:hidden';
      preview.innerHTML = html;
      document.body.append(preview);
    }, content);
  } else {
    await page.goto('about:blank');
    await page.setContent(`<!doctype html><html><head><title>${title}</title></head><body style="margin:0"><main id="showcase-print-preview">${content}</main></body></html>`);
  }
  await page.locator('#showcase-print-preview img').evaluateAll((images: HTMLImageElement[]) =>
    Promise.all(images.map((image) => image.decode())));
  if (!motion) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const footer = document.querySelector('#showcase-print-preview footer');
      if (!footer || footer.getBoundingClientRect().bottom > innerHeight) {
        throw new Error('Printable preview is cropped below the viewport.');
      }
    });
  }
}

const sceneWishes = new Map<AnyPage, string>();

const sceneSteps = [
  {
    run: async ({ page }: any) => {
      const browser = page.context().browser();
      const { host, second, third, contexts } = await setupLobby({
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
      sceneWishes.set(second.page, 'Gem');
      sceneWishes.set(third.page, 'Arak');
      (globalThis as any).__showcaseScene = { context: page.context(), host, second, third, contexts, pages: [page, host.page, second.page, third.page] };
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
  { run: async ({ page }: any) => { await openGuide(page); } },
  { screenshot: '05b-turn-guide' },
  { run: async ({ page }: any) => { await showWorkedTurn(page); } },
  { screenshot: '05c-worked-turn' },
  { viewport: 'mobile' },
  { run: async ({ page }: any) => { await page.locator('#guide-dialog details').scrollIntoViewIfNeeded(); } },
  { screenshot: '05d-mobile-worked-turn' },
  { click: '#guide-close' },
  { viewport: 'desktop' },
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
  { waitFor: '#public-stellar-board canvas' },
  { wait: 1000 },
  { screenshot: '09-battle-view' },
  { click: '#public-stellar-board [data-board-worlds] button' },
  { waitFor: '#public-planet-panel:not([hidden])' },
  { screenshot: '09b-planet-inspector' },
  { click: '[data-close-public="planet"]' },
  { click: '[data-public-panel="log"]' },
  { screenshot: '09c-battle-chronicle' },
  { click: '[data-close-public="log"]' },
  { viewport: 'mobile' },
  { wait: 1000 },
  { screenshot: '10-mobile-battle-view' },
  { click: '[data-public-panel="roster"]' },
  { screenshot: '10b-mobile-player-readout' },
  { click: '[data-close-public="roster"]' },
  { viewport: 'desktop' },
  {
    run: async ({ page }: any) => {
      const keeper = await page.context().newPage();
      await keeper.goto(SCENE_URL, { waitUntil: 'load' });
      await waitSeated(keeper, 'Mira');
      await page.goto(`${SCENE_URL}?view=spectator`, { waitUntil: 'load' });
      await page.waitForSelector('#public-stellar-board canvas', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(1000);
    },
  },
  { screenshot: '11-spectator-entry' },
  {
    run: async ({ page }: any) => {
      const scene = (globalThis as any).__showcaseScene;
      await Promise.all(scene.contexts.map((context: AnyContext) => context.close()));
      await prepareGif(page.context().browser());
    },
  },
];

const config = {
  name: 'Space Wars',
  outDir: 'docs/showcase',
  server: {
    mode: 'command',
    command: `SHOWCASE_PORT=${SCENE_PORT} SHOWCASE_GIF_PORT=${GIF_PORT} SHOWCASE_STATE_DIR="${STATE_DIR}" exec node --import tsx scripts/showcase-server.ts`,
    url: SCENE_URL,
  },
  context: {
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'no-preference',
  },
  reset: { localStorage: ['seat', 'space-wars-hide-hints'], cookies: true },
  viewports: {
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 },
  },
  mask: ['#private-code', '#reset-code', '.private-code', '#host-addresses'],
  readme: {
    title: 'Space Wars showcase',
    intro: 'Explore a four-player battle, the Turn guide and worked example, planet-personality chronicle, desktop/mobile stellar maps, and the full-art papercraft print-and-play kit. Printable previews show the actual generated PDFs, not assembled models. Capture and playback notes are in docs/showcase/NOTES.md in the repository.',
  },
  scenes: [
    {
      name: 'walkthrough',
      viewport: 'desktop',
      steps: sceneSteps,
    },
    {
      name: 'print-and-play',
      viewport: 'desktop',
      steps: [
        { run: async ({ page }: any) => { await showPrintPreview(page, 'board'); } },
        { screenshot: '12-tabletop-board' },
        { run: async ({ page }: any) => { await showPrintPreview(page, 'cards'); } },
        { screenshot: '13-tabletop-cards-and-mats' },
        { run: async ({ page }: any) => { await showPrintPreview(page, 'props'); } },
        { screenshot: '14-papercraft-and-missiles' },
      ],
    },
  ],
  gif: {
    name: 'space-wars.gif',
    viewport: { width: 1024, height: 640 },
    size: { width: 960, height: 600 },
    fps: 8,
    steps: [
      {
        run: async ({ page }: any) => {
          if (!(globalThis as any).__showcaseGif) await prepareGif(page.context().browser());
          const tour = (globalThis as any).__showcaseGif;
          await page.addInitScript(({ identity, origin }: any) => {
            if (location.origin !== origin) return;
            localStorage.setItem('seat', JSON.stringify(identity));
            document.addEventListener('DOMContentLoaded', () => {
              const style = document.createElement('style');
              style.textContent = '#private-code, #reset-code, .private-code { display:none !important; }';
              document.head.append(style);
            }, { once: true });
          }, { identity: tour.identity, origin: new URL(GIF_URL).origin });
        },
      },
      { goto: GIF_URL },
      {
        run: async ({ page }: any) => {
          const tour = (globalThis as any).__showcaseGif;
          await waitSeated(page, 'Mira');
          await page.waitForSelector('#hand-panel:not([hidden])');
          await tour.context.close();
          tour.pages[0] = page;
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.evaluate(() => {
            const marker = document.createElement('span');
            marker.style.cssText = 'position:fixed;right:0;top:0;width:1px;height:1px;z-index:2147482999;pointer-events:none;background:#fff';
            document.body.append(marker);
            let light = false;
            setInterval(() => { light = !light; marker.style.background = light ? '#fff' : '#eee'; }, 500);
          });
        },
      },
      { caption: [1, 'Command your planet', 'Four players, four abilities and one main action each turn'] },
      { wait: 1700 },
      { run: async ({ page }: any) => { await openGuide(page); await showWorkedTurn(page); } },
      { caption: [2, 'Learn a complete turn', 'Follow the checklist and a worked build example'] },
      { wait: 2600 },
      { click: '#guide-close' },
      { click: '.hand-card' },
      { caption: [3, 'Inspect your cards', 'Explore abilities and costs before deciding'] },
      { wait: 1700 },
      { click: '#card-dialog-close' },
      {
        run: async ({ page }: any) => {
          await page.locator('#battlefield-panel').scrollIntoViewIfNeeded();
          await page.waitForSelector('#stellar-board canvas', { state: 'visible', timeout: 15000 });
        },
      },
      { caption: [4, 'Complete a main action', 'Build or draw, then end the turn to pass play'] },
      { run: async ({ page }: any) => {
        if (!(await isActiveTurn(page))) throw new Error('The showcase player is not on Turn.');
        if (!(await tryBuild(page))) {
          if (!(await drawInstead(page))) throw new Error('No showcase Main action was available.');
        }
        await page.waitForTimeout(900);
        if (!(await endTurn(page))) throw new Error('The showcase Turn could not end.');
      } },
      { waitFor: '#public-stellar-board canvas' },
      { caption: [5, 'Watch the stellar map', 'The confirmed turn advance opens the public view'] },
      { wait: 2000 },
      { click: '#public-stellar-board [data-board-worlds] button' },
      { caption: [6, 'Inspect a planet', 'Explore live public readouts and battle activity'] },
      { wait: 2000 },
      { click: '[data-close-public="planet"]' },
      { click: '[data-public-panel="log"]' },
      { caption: [7, 'Hear the planets speak', 'Four personalities, confirmed events and no private card details'] },
      { wait: 3000 },
      { run: async ({ page }: any) => { await showPrintPreview(page, 'props', true); } },
      { caption: [8, 'Play away from a screen', 'Print papercraft and tagged missiles—no flight log required'] },
      { wait: 3000 },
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
export const { name, outDir, server, context, reset, viewports, mask, readme, scenes, gif, video, overlay } = config;
export default config;
