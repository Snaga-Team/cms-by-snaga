import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { CliError, type Answer } from './cli-types.ts';

const shotUsage = `pnpm cms shot <address> [options]

  <address>          /pricing, or a whole one, such as a link to a draft that a person has shared
  --widths 1440,390  Widths of the window
  --part <selector>  Only this element, or the number of a section in <main>: 2
  --scheme light     light or dark
  --base <address>   http://localhost:5173

It needs a running site and Chrome or Chromium. CHROME is the path to it.`;

const BROWSERS = [
	...['chromium', 'google-chrome-stable', 'google-chrome', 'chromium-browser', 'microsoft-edge'],
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
/** A model sees a larger picture only made smaller. */
const LIMIT = 1500;
const GAP = 24;
const LOADING = 15_000;

/** Starts it and returns the port where it takes commands. */
async function start(path: string, profile: string) {
	const browser = spawn(
		path,
		[
			...['--headless=new', '--remote-debugging-port=0', '--hide-scrollbars', '--no-first-run'],
			`--user-data-dir=${profile}`,
			'about:blank',
		],
		{ stdio: ['ignore', 'ignore', 'pipe'] },
	);
	const port = await new Promise<string | undefined>((resolve) => {
		let text = '';
		const timer = setTimeout(() => resolve(undefined), LOADING);
		const end = (value: string | undefined) => {
			clearTimeout(timer);
			resolve(value);
		};
		browser.on('error', () => end(undefined));
		browser.on('exit', () => end(undefined));
		browser.stderr.on('data', (data) => {
			text += data;
			const found = /ws:\/\/[^:]+:(\d+)\//.exec(text);
			if (found) end(found[1]);
		});
	});
	if (port) return { browser, port };
	await stop(browser);
	return undefined;
}
async function stop(browser: ChildProcess) {
	if (browser.pid === undefined || browser.exitCode !== null || browser.signalCode) return;
	const exit = once(browser, 'exit');
	browser.kill();
	await exit;
}

interface Message {
	id?: number;
	method?: string;
	params?: Record<string, any>;
	result?: Record<string, any>;
	error?: { message: string };
}
/** The page was taken away while it was looked at, as when Vite loads it again. */
class BrowserError extends CliError {}

/** One tab, by the protocol of the developer tools. */
async function openTab(port: string) {
	const answer = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
	const { webSocketDebuggerUrl } = (await answer.json()) as { webSocketDebuggerUrl: string };
	const socket = new WebSocket(webSocketDebuggerUrl);
	await once(socket, 'open');
	const waiting = new Map<number, (message: Message) => void>();
	const listeners: ((message: Message) => void)[] = [];
	let last = 0;
	socket.addEventListener('message', ({ data }) => {
		const message = JSON.parse(String(data)) as Message;
		if (message.id !== undefined) waiting.get(message.id)?.(message);
		else for (const listener of listeners) listener(message);
	});
	return {
		on: (listener: (message: Message) => void) => listeners.push(listener),
		send: (method: string, params: object = {}) =>
			new Promise<Record<string, any>>((resolve, reject) => {
				const id = ++last;
				const timer = setTimeout(
					() => reject(new BrowserError(`The browser did not answer ${method}`)),
					LOADING,
				);
				waiting.set(id, ({ result, error }) => {
					clearTimeout(timer);
					waiting.delete(id);
					if (error) reject(new BrowserError(`The browser: ${error.message}`));
					else resolve(result ?? {});
				});
				socket.send(JSON.stringify({ id, method, params }));
			}),
	};
}

export interface Shot {
	width: number;
	file: string;
	size: string;
	status: number;
	/** How far something stands out to the right, in pixels. */
	overflow: number;
	errors: string[];
}

async function shoot(
	port: string,
	folder: string,
	url: string,
	width: number,
	{ part, scheme }: { part: string | undefined; scheme: string },
): Promise<Shot> {
	const { on, send } = await openTab(port);
	const errors: string[] = [];
	let status = 0;
	let loaded = () => {};
	const load = new Promise<void>((resolve) => (loaded = resolve));
	on(({ method, params = {} }) => {
		if (method === 'Runtime.exceptionThrown') {
			const { exception, text } = params.exceptionDetails;
			errors.push(String(exception?.description ?? text).split('\n')[0]!);
		}
		if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
			errors.push(params.args.map((one: any) => one.value ?? one.description ?? '').join(' '));
		}
		if (method === 'Network.responseReceived' && params.type === 'Document') {
			status = params.response.status;
		}
		if (method === 'Page.loadEventFired') loaded();
	});
	await send('Runtime.enable');
	await send('Network.enable');
	await send('Page.enable');
	await send('Emulation.setDeviceMetricsOverride', {
		width,
		height: width < 600 ? 812 : 900,
		deviceScaleFactor: 1,
		mobile: false,
	});
	await send('Emulation.setEmulatedMedia', {
		features: [
			{ name: 'prefers-color-scheme', value: scheme },
			{ name: 'prefers-reduced-motion', value: 'reduce' },
		],
	});
	const { errorText } = await send('Page.navigate', { url });
	if (errorText) {
		throw new CliError(`${url} does not open (${errorText}). Start the site with pnpm dev`);
	}
	const run = async (expression: string) => {
		const { result } = await send('Runtime.evaluate', {
			expression,
			awaitPromise: true,
			returnByValue: true,
		});
		return result?.value;
	};
	// The process does not have to wait for the end of a limit that was not needed.
	await Promise.race([load, wait(LOADING, undefined, { ref: false })]);
	// Pictures further down wait for the visitor, and a component may need a moment to start.
	await run(`(async () => {
		const images = [...document.images];
		for (const image of images) image.loading = 'eager';
		const all = [document.fonts.ready, ...images.map((one) => one.decode().catch(() => {}))];
		await Promise.race([Promise.all(all), new Promise((resolve) => setTimeout(resolve, 5000))]);
	})()`);
	await wait(500);
	const selector = part && /^\d+$/.test(part) ? undefined : part;
	const element = selector
		? `document.querySelector(${JSON.stringify(selector)})`
		: part
			? `[...document.querySelectorAll('main section')].filter((one) => !one.parentElement.closest('section'))[${Number(part) - 1}]`
			: 'document.documentElement';
	const box = await run(`(() => {
		const element = ${element};
		if (!element) return undefined;
		const { x, y, width, height } = element.getBoundingClientRect();
		const overflow = document.documentElement.scrollWidth - innerWidth;
		return { x: x + scrollX, y: y + scrollY, width, height, overflow };
	})()`);
	if (!box || !(box.width > 0 && box.height > 0)) {
		throw new CliError(`${url} (${status}) has nothing to show for “${part ?? 'the page'}”`);
	}
	const { overflow, ...clip } = box;
	const { data } = await send('Page.captureScreenshot', {
		format: 'png',
		captureBeyondViewport: true,
		clip: { ...clip, scale: 1 },
	});
	const file = join(folder, `${width}.png`);
	await (await fold(Buffer.from(data, 'base64'))).toFile(file);
	const size = `${Math.round(clip.width)}×${Math.round(clip.height)}`;
	return { width, file, size, status, overflow: Math.max(0, overflow), errors };
}

/** A long page becomes columns side by side, so that one picture of it can still be read. */
export async function fold(picture: Buffer) {
	const { width, height } = await sharp(picture).metadata();
	const count = Math.max(1, Math.round(Math.sqrt(height / width)));
	const tall = Math.ceil(height / count);
	const columns = await Promise.all(
		Array.from({ length: count }, async (_, index) => {
			const top = index * tall;
			const area = { left: 0, top, width, height: Math.min(tall, height - top) };
			const input = await sharp(picture).extract(area).toBuffer();
			return { input, left: index * (width + GAP), top: 0 };
		}),
	);
	const sheet = { width: count * (width + GAP) - GAP, height: tall, channels: 3 as const };
	const joined = await sharp({ create: { ...sheet, background: 'gray' } })
		.composite(columns)
		.png()
		.toBuffer();
	return sharp(joined).resize({
		width: LIMIT,
		height: LIMIT,
		fit: 'inside',
		withoutEnlargement: true,
	});
}

export function readShotArgs(args: string[]) {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			widths: { type: 'string', default: '1440,390' },
			part: { type: 'string' },
			scheme: { type: 'string', default: 'light' },
			base: { type: 'string', default: 'http://localhost:5173' },
		},
	});
	const widths = values.widths.split(',').map(Number);
	const [address, ...rest] = positionals;
	const isRight =
		address !== undefined &&
		rest.length === 0 &&
		widths.every((width) => Number.isInteger(width) && width >= 200 && width <= 4000) &&
		['light', 'dark'].includes(values.scheme);
	if (!isRight || !URL.canParse(address, values.base)) throw new CliError(shotUsage);
	const url = new URL(address, values.base);
	if (!/^https?:$/.test(url.protocol)) throw new CliError(shotUsage);
	return { url: url.href, widths: [...new Set(widths)], part: values.part, scheme: values.scheme };
}

/** `args`: everything after `pnpm cms shot`. */
export async function answerShot(args: string[]): Promise<Answer> {
	let options: ReturnType<typeof readShotArgs>;
	try {
		options = readShotArgs(args);
	} catch (error) {
		throw error instanceof CliError ? error : new CliError((error as Error).message);
	}
	const profile = await mkdtemp(join(tmpdir(), 'snaga-browser-'));
	let browser: ChildProcess | undefined;
	try {
		let port = '';
		for (const path of process.env.CHROME ? [process.env.CHROME] : BROWSERS) {
			const started = await start(path, profile);
			if (!started) continue;
			({ browser, port } = started);
			break;
		}
		if (!browser) throw new CliError('No browser: set CHROME to the path of Chrome or Chromium');
		const folder = await mkdtemp(join(tmpdir(), 'snaga-shot-'));
		const { url, widths } = options;
		const all = await Promise.allSettled(
			widths.map((width) =>
				shoot(port, folder, url, width, options).catch((error: unknown) => {
					if (error instanceof BrowserError) return shoot(port, folder, url, width, options);
					throw error;
				}),
			),
		);
		const shots = all.map((one) => {
			if (one.status === 'rejected') throw one.reason;
			return one.value;
		});
		return {
			data: shots,
			text: shots
				.map(({ width, file, size, status, overflow, errors }) =>
					[
						`${width}: ${file} (${size})`,
						status !== 200 && `status ${status}`,
						overflow > 0 && `wider than the window by ${overflow}px`,
						...new Set(errors.map((one) => `error: ${one}`)),
					]
						.filter(Boolean)
						.join(', '),
				)
				.join('\n'),
		};
	} finally {
		if (browser) await stop(browser);
		await rm(profile, { recursive: true, force: true, maxRetries: 5 });
	}
}
