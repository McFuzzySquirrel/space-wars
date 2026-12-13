import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { startHost } from '../src/host.js';

const root = process.cwd();
const stateDir = resolve(process.env.SHOWCASE_STATE_DIR ?? join(root, '.showcase'));

function seeded(seed: number) {
  let value = seed;
  return (upper: number) => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * upper);
  };
}

await mkdir(stateDir, { recursive: true });
const sceneHost = await startHost({
  port: Number(process.env.SHOWCASE_PORT ?? 4317),
  host: '127.0.0.1',
  randomIndex: seeded(7),
  saveDir: join(stateDir, 'saves-scene'),
});
await writeFile(join(stateDir, 'host-token'), sceneHost.controlToken, { mode: 0o600 });
console.log(`[showcase] scene host ready at http://127.0.0.1:${sceneHost.port}/`);

const gifHost = await startHost({
  port: Number(process.env.SHOWCASE_GIF_PORT ?? 4318),
  host: '127.0.0.1',
  randomIndex: seeded(11),
  saveDir: join(stateDir, 'saves-gif'),
});
await writeFile(join(stateDir, 'gif-host-token'), gifHost.controlToken, { mode: 0o600 });
console.log(`[showcase] gif host ready at http://127.0.0.1:${gifHost.port}/`);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const force = setTimeout(() => process.exit(0), 1500);
  force.unref();
  await Promise.allSettled([sceneHost.close(), gifHost.close()]);
  if (dirname(stateDir) === join(root, '.showcase') && /^capture-[0-9a-f-]+$/.test(basename(stateDir))) {
    await rm(stateDir, { recursive: true, force: true });
  }
  process.exit(0);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
process.on('SIGHUP', () => void stop());
