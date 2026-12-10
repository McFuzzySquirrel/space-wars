import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { mkdtemp, writeFile, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { configuration, parseArgs, waitUntilReady } from '../src/cli.js';
import { createVerifier, parseVerifier, verifyPassword } from '../src/credentials.js';

test('CLI validates ports, origins, bindings and options without accepting shell syntax', () => {
  assert.equal(parseArgs(['setup', '--name', 'friends', '--url', 'https://game.example.test']).name, 'friends');
  for (const args of [['setup', '--password', 'secret'], ['setup', '--name', '../other'],
    ['setup', '--port'], ['setup', '--port', '2', '--port', '3'],
    ['setup', '--address', 'foo', '--url', 'http://foo'], ['start', '--port', '3000']]) {
    assert.throws(() => parseArgs(args));
  }
  assert.deepEqual(configuration('4567', '127.0.0.1', '', 'https://game.example.test:8443'),
    { port: 4567, bind: '127.0.0.1', url: 'https://game.example.test:8443/', mapping: '127.0.0.1:4567:3000' });
  assert.equal(configuration('3001', '0.0.0.0', '192.168.1.10').url, 'http://192.168.1.10:3001/');
  assert.equal(configuration('3001', '::1', '::1').mapping, '[::1]:3001:3000');
  for (const port of ['0', '65536', '1.2', '-1', '3e3', '']) {
    assert.throws(() => configuration(port, '0.0.0.0', 'localhost'));
  }
  for (const url of ['ftp://example.com', 'http://user:pass@example.com', 'http://example.com/path',
    'http://example.com?host=private', 'http://example.com#host=private']) {
    assert.throws(() => configuration('3000', '0.0.0.0', '', url));
  }
  assert.throws(() => configuration('3000', '0.0.0.0', 'host;echo bad'));
});

test('host passwords produce salted verifiers and reject invalid input', async () => {
  const password = 'a good private password';
  const first = await createVerifier(password);
  const second = await createVerifier(password);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, parseVerifier(first)), true);
  assert.equal(await verifyPassword('a wrong password', parseVerifier(first)), false);
  assert.throws(() => parseVerifier(`${first}\n`));
  await assert.rejects(createVerifier('short'), /12 and 256/);
  await assert.rejects(createVerifier('a'.repeat(257)), /12 and 256/);
});

test('readiness rejects non-game responses and unavailable ports', async (t) => {
  const server = createServer((_request, response) => response.end('{}'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const port = (server.address() as AddressInfo).port;
  await assert.rejects(waitUntilReady(port, '127.0.0.1', 1), /Invalid game readiness response/);
});

test('installed launcher uses safe Podman arguments and refuses unowned containers', { timeout: 10000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('Executable fake uses a POSIX shebang; CLI itself uses cross-platform Node APIs.');
    return;
  }
  const directory = await mkdtemp(join(tmpdir(), 'space-wars-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const record = join(directory, 'calls.jsonl');
  await writeFile(join(directory, 'podman'), `#!/usr/bin/env node
import { appendFileSync, readFileSync, statSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(process.env.TEST_RECORD, JSON.stringify(args) + '\\n');
if (args[0] === 'info') console.log('test');
else if (args[0] === 'container') console.log(JSON.stringify([{Config:{Labels:process.env.TEST_OWNED === 'yes' ?
{'io.space-wars.launcher':'1','io.space-wars.launcher.url':'http://localhost:3000/'} : {}},State:{Running:true}}]));
else if (args[0] === 'ps') console.log(JSON.stringify([{Names:['friends']}]));
else if (args[0] === 'secret' && args[1] === 'create') {
  if (readFileSync(args[3], 'utf8') !== 'test-verifier' || (statSync(args[3]).mode & 0o777) !== 0o600) process.exit(2);
}
`, { mode: 0o755 });
  await writeFile(join(directory, 'package.json'), '{"type":"module"}');
  const launch = async (args: string[], owned = false) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../scripts/space-wars.js', import.meta.url)), ...args], {
      cwd: directory,
      env: { ...process.env, PATH: `${directory}${delimiter}${process.env.PATH}`, TEST_RECORD: record, TEST_OWNED: owned ? 'yes' : 'no' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.stderr.on('data', (data) => { output += data; });
    const [code] = await once(child, 'close');
    return { code, output };
  };
  assert.match((await launch(['status', '--name', 'friends'])).output, /not managed/);
  assert.equal((await launch(['stop', '--name', 'friends'], true)).code, 0);
  assert.match((await launch(['setup', '--name', 'friends'])).output, /already exists/);
  const calls = (await readFile(record, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  assert.ok(calls.some((args) => JSON.stringify(args) === JSON.stringify(['stop', 'friends'])));
  assert.ok(!calls.some((args) => args.includes('run') || args.includes('rm') || args.includes('build')));
  const interactive = spawn(process.execPath, [fileURLToPath(new URL('../scripts/space-wars.js', import.meta.url)), 'setup', '--name', 'new-game'], {
    cwd: directory,
    env: { ...process.env, PATH: `${directory}${delimiter}${process.env.PATH}`, TEST_RECORD: record },
    stdio: 'pipe',
  });
  let interactiveOutput = '';
  let stage = 0;
  interactive.stdout.on('data', (data) => {
    interactiveOutput += data;
    if (stage === 0 && interactiveOutput.includes('Published port')) {
      stage = 1;
      interactive.stdin.write('\n');
    } else if (stage === 1 && interactiveOutput.includes('Bind IP [')) {
      stage = 2;
      interactive.stdin.write('100.100.100.100\n');
    } else if (stage === 2 && interactiveOutput.includes('Reachable IP/hostname [')) {
      stage = 3;
      interactive.stdin.end('host.example.test\n');
    }
  });
  interactive.stderr.on('data', (data) => { interactiveOutput += data; });
  assert.notEqual((await once(interactive, 'close'))[0], 0);
  assert.equal(stage, 3);
  assert.match(interactiveOutput, /Bind IP 100\.101\.102\.103; Reachable IP\/hostname your-host\.your-tailnet\.ts\.net/);
  assert.match(interactiveOutput, /tailscale ip -4.*bind IP/i);
  assert.match(interactiveOutput, /0\.0\.0\.0 exposes the port on all interfaces/);
  assert.match(interactiveOutput, /interactive terminal/);
  const cliUrl = new URL('../src/cli.ts', import.meta.url).href;
  const provision = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `const {provisionContainer,configuration}=await import(${JSON.stringify(cliUrl)});
     await provisionContainer('friends',configuration('4321','127.0.0.1','','https://game.example.test:8443'),'test-verifier');`], {
    env: { ...process.env, PATH: `${directory}${delimiter}${process.env.PATH}`, TEST_RECORD: record },
    stdio: 'pipe',
  });
  let errors = '';
  provision.stderr.on('data', (data) => { errors += data; });
  assert.equal((await once(provision, 'close'))[0], 0, errors);
  const created: string[][] = (await readFile(record, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  const build = created.find((args) => args[0] === 'build');
  assert.ok(build);
  assert.equal(build.at(-1), fileURLToPath(new URL('../', import.meta.url)));
  const run = created.find((args) => args[0] === 'run');
  assert.ok(run);
  assert.ok(run.includes('127.0.0.1:4321:3000'));
  assert.ok(run.includes('SPACE_WARS_URL=https://game.example.test:8443/'));
  assert.ok(run.includes('friends-saves:/home/node/.space-wars/saves'));
  assert.ok(run.includes('friends-host,type=mount,target=host-password,uid=1000,gid=1000,mode=0400'));
  assert.ok(!run.join(' ').includes('test-verifier'));
  const secret = created.find((args) => args[0] === 'secret' && args[1] === 'create');
  assert.ok(secret);
  await assert.rejects(access(secret[3]));
});
