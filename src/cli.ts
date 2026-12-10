import { spawn } from 'node:child_process';
import { isIP } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { emitKeypressEvents } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { createVerifier } from './credentials.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const owner = 'io.space-wars.launcher';
const help = `Space Wars (Node.js 20+ and a running Podman engine required)

Install from a checkout: npm install --global .
space-wars setup [--address IP_OR_HOST | --url HTTP_OR_HTTPS_ORIGIN]
                 [--port 3000] [--bind 0.0.0.0] [--name space-wars]
space-wars start|stop|status|logs [--name space-wars]

Setup prompts for omitted settings and a hidden host password (12-256 characters).
It builds the bundled application and starts a detached container with named saves.
Use --bind 127.0.0.1 behind a local HTTPS reverse proxy. Public URL ports need not
match --port, which is the published port on this computer.
On macOS/Windows, initialize/start your Podman machine before setup.
No registry publication, DNS, TLS or router configuration is performed.
Existing containers/secrets are never overwritten. For new settings/password,
stop and remove your managed container explicitly (without -v), remove its
named password secret, and run setup again. The named saves volume is preserved.`;

export function parseArgs(args: string[]) {
  const [command = 'help', ...rest] = args;
  if (!['help', '--help', '-h', 'setup', 'start', 'stop', 'status', 'logs'].includes(command)) {
    throw new Error(`Unknown command: ${command}. Run space-wars --help.`);
  }
  const options = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 2) {
    const key = rest[index];
    const value = rest[index + 1];
    if (!['--name', ...(command === 'setup' ? ['--address', '--url', '--port', '--bind'] : [])].includes(key) ||
        !value || value.startsWith('--') || options.has(key)) {
      throw new Error(`Invalid or duplicate option: ${key}. Run space-wars --help.`);
    }
    options.set(key, value);
  }
  const name = options.get('--name') ?? 'space-wars';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(name)) throw new Error('Invalid container name.');
  if (options.has('--address') && options.has('--url')) throw new Error('Use either --address or --url, not both.');
  return { command, options, name };
}

export function configuration(portText: string, bind: string, address: string, explicitUrl?: string) {
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port must be an integer between 1 and 65535.');
  }
  if (!isIP(bind)) throw new Error('Bind address must be a local IPv4 or IPv6 address.');
  if (!explicitUrl && !address.trim()) throw new Error('Enter a reachable IP address or hostname.');
  if (!explicitUrl && (!/^[a-zA-Z0-9.:[\]-]+$/.test(address) ||
      (!isIP(address) && address.includes(':')))) {
    throw new Error('Use --address with an IP/hostname, or --url with a complete HTTP/HTTPS origin.');
  }
  let url: URL;
  try {
    const host = isIP(address) === 6 ? `[${address}]` : address;
    url = new URL(explicitUrl ?? `http://${host}:${port}`);
  } catch {
    throw new Error('Enter a valid HTTP or HTTPS origin.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('URL must be an HTTP/HTTPS origin without credentials, path, query or fragment.');
  }
  const mapping = `${isIP(bind) === 6 ? `[${bind}]` : bind}:${port}:3000`;
  return { port, bind, url: url.href, mapping };
}

export function runPodman(args: string[], inherit = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('podman', args, {
      stdio: ['ignore', inherit ? 'inherit' : 'pipe', inherit ? 'inherit' : 'pipe'],
    });
    let output = '';
    let errors = '';
    child.stdout?.on('data', (data) => { output += data; });
    child.stderr?.on('data', (data) => { errors += data; });
    child.on('error', (error: NodeJS.ErrnoException) => {
      reject(new Error(error.code === 'ENOENT' ? 'Podman is not installed or not on PATH.' : error.message));
    });
    child.on('close', (code) => {
      if (code === 0) resolve(output.trim());
      else reject(new Error(`podman ${args[0]} failed (${code}): ${errors.trim() || 'See Podman output above.'}`));
    });
  });
}

function hiddenPassword(label: string): Promise<string> {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Setup requires an interactive terminal for the hidden password prompt.');
  emitKeypressEvents(stdin);
  const wasRaw = stdin.isRaw;
  stdin.setRawMode(true);
  stdin.resume();
  stdout.write(label);
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      stdin.off('keypress', keypress);
      stdin.setRawMode(wasRaw);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const keypress = (text: string | undefined, key: { name?: string; ctrl?: boolean }) => {
      if (key.ctrl && key.name === 'c') finish(new Error('Setup cancelled.'));
      else if (key.name === 'return' || key.name === 'enter') finish();
      else if (key.name === 'backspace') value = [...value].slice(0, -1).join('');
      else if (text && !key.ctrl && !/[\u0000-\u001f\u007f]/.test(text)) {
        if (value.length < 257) value += text;
      }
    };
    stdin.on('keypress', keypress);
  });
}

type Container = { Config: { Labels?: Record<string, string> }; State: { Running: boolean } };

async function inspectManaged(name: string): Promise<Container> {
  const result: Container[] = JSON.parse(await runPodman(['container', 'inspect', name]));
  const container = result[0];
  if (!container || container.Config.Labels?.[owner] !== '1') {
    throw new Error(`Container ${name} is not managed by this CLI; choose another --name.`);
  }
  return container;
}

export async function waitUntilReady(port: number, bind: string, attempts = 30) {
  const host = bind === '0.0.0.0' ? '127.0.0.1' : bind === '::' ? '[::1]' : isIP(bind) === 6 ? `[${bind}]` : bind;
  let failure = '';
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(`http://${host}:${port}/join.json`, { signal: AbortSignal.timeout(1000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const entries: unknown = await response.json();
      if (!Array.isArray(entries) || !entries.length || !entries.every((entry) =>
        entry && typeof entry.url === 'string' && typeof entry.qr === 'string')) {
        throw new Error('Invalid game readiness response.');
      }
      return;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`Game did not become ready: ${failure}`);
}

async function ready(name: string, labels: Record<string, string>) {
  try {
    await waitUntilReady(Number(labels[`${owner}.port`]), labels[`${owner}.bind`]);
  } catch (error) {
    console.error(`Container ${name} was retained. Check space-wars logs --name ${name}.`);
    await runPodman(['logs', '--tail', '30', name], true);
    throw error;
  }
  console.log(`Space Wars is ready: ${labels[`${owner}.url`]}\nOpen this URL and select Host controls to enter your password.\nShare only the player URL. Saves: ${name}-saves`);
}

export async function provisionContainer(name: string, config: ReturnType<typeof configuration>, verifier: string) {
  console.log(`Building Space Wars for ${config.url}`);
  await runPodman(['build', '-t', `${name}-image`, '-f', `${root}Containerfile`, root], true);
  const secretDir = await mkdtemp(join(tmpdir(), 'space-wars-secret-'));
  try {
    const secretFile = join(secretDir, 'verifier');
    await writeFile(secretFile, verifier, { mode: 0o600 });
    await runPodman(['secret', 'create', `${name}-host`, secretFile]);
  } finally {
    await rm(secretDir, { recursive: true, force: true });
  }
  const labels = {
    [owner]: '1', [`${owner}.port`]: String(config.port), [`${owner}.bind`]: config.bind, [`${owner}.url`]: config.url,
  };
  await runPodman(['run', '-d', '--name', name, '--restart', 'unless-stopped',
    ...Object.entries(labels).flatMap(([key, value]) => ['--label', `${key}=${value}`]),
    '-p', config.mapping, '-e', `SPACE_WARS_URL=${config.url}`,
    '-e', 'SPACE_WARS_HOST_PASSWORD_FILE=/run/secrets/host-password',
    '--secret', `${name}-host,type=mount,target=host-password,uid=1000,gid=1000,mode=0400`,
    '-v', `${name}-saves:/home/node/.space-wars/saves`, `${name}-image`]);
  return labels;
}

export async function main(args: string[]) {
  const { command, options, name } = parseArgs(args);
  if (['help', '--help', '-h'].includes(command)) {
    console.log(help);
    return;
  }
  await runPodman(['info', '--format', '{{.Host.Arch}}']).catch((error: Error) => {
    throw new Error(`${error.message}\nPodman must be installed and its engine running. On macOS/Windows use podman machine init (once), then podman machine start.`);
  });
  if (command !== 'setup') {
    const container = await inspectManaged(name);
    if (command === 'status') console.log(`${name}: ${container.State.Running ? 'running' : 'stopped'}\n${container.Config.Labels?.[`${owner}.url`]}`);
    else if (command === 'logs') await runPodman(['logs', '--tail', '100', name], true);
    else if (command === 'stop') {
      await runPodman(['stop', name]);
      console.log(`${name} stopped. Saves and host password are retained.`);
    } else {
      if (!container.State.Running) await runPodman(['start', name]);
      await ready(name, container.Config.Labels ?? {});
    }
    return;
  }
  const containers: { Names: string[] }[] = JSON.parse((await runPodman(['ps', '-a', '--format', 'json'])) || '[]');
  if (containers.some((container) => container.Names.includes(name))) {
    throw new Error(`Container ${name} already exists. Use space-wars start --name ${name}, or choose another name.`);
  }
  const secrets = (await runPodman(['secret', 'ls', '--format', '{{.Name}}'])).split(/\r?\n/);
  if (secrets.includes(`${name}-host`)) {
    throw new Error(`Secret ${name}-host already exists. Choose another name or explicitly remove that secret before setup.`);
  }
  const terminal = createInterface({ input: stdin, output: stdout });
  let config: ReturnType<typeof configuration>;
  try {
    if (!options.has('--bind') || (!options.has('--address') && !options.has('--url'))) {
      console.log('Tailscale example (replace with your own): Bind IP 100.101.102.103; Reachable IP/hostname your-host.your-tailnet.ts.net.');
      console.log('Run "tailscale ip -4" to find the bind IP; use your tailnet hostname or IP as the reachable address.');
      console.log('The default bind 0.0.0.0 exposes the port on all interfaces; restrict access with a firewall.');
    }
    const port = options.get('--port') ?? ((await terminal.question('Published port [3000]: ')) || '3000');
    const bind = options.get('--bind') ?? ((await terminal.question('Bind IP [0.0.0.0; use 127.0.0.1 behind a local proxy]: ')) || '0.0.0.0');
    const defaultAddress = Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])
      .find((entry) => entry.family === 'IPv4' && !entry.internal)?.address ?? 'localhost';
    const address = options.get('--address') ?? (options.has('--url') ? '' :
      (await terminal.question(`Reachable IP/hostname [${defaultAddress}]: `)) || defaultAddress);
    config = configuration(port, bind, address, options.get('--url'));
  } finally {
    terminal.close();
  }
  const password = await hiddenPassword('Host password (12-256 characters): ');
  const confirmation = await hiddenPassword('Confirm host password: ');
  if (password !== confirmation) throw new Error('Passwords do not match.');
  const verifier = await createVerifier(password);
  const labels = await provisionContainer(name, config, verifier);
  await ready(name, labels);
}
