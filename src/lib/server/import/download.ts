import { lookup as lookupName } from 'node:dns/promises';
import { get } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

/** Why there is no file. The text is for people. */
export class DownloadError extends Error {
	override name = 'DownloadError';
}

const MOST_REDIRECTS = 5;
/** For the whole file. */
const TIMEOUT = 60_000;

/** Networks that are not the public Internet. */
const closed = new BlockList();
for (const [network, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 3],
] as const) {
	closed.addSubnet(network, prefix, 'ipv4');
}
const open6 = new BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
// Tunnels carry an IPv4 address inside, and the rest is for documents and tests.
for (const [network, prefix] of [
	['2001::', 23],
	['2001:db8::', 32],
	['2002::', 16],
	['3fff::', 20],
] as const) {
	closed.addSubnet(network, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !closed.check(address, 'ipv4');
	return family === 6 && open6.check(address, 'ipv6') && !closed.check(address, 'ipv6');
}

const CLOSED = 'The address leads into an internal network';

/** The address of a server that may be asked. Throws when any address of the name is internal. */
export async function resolvePublic(
	host: string,
	resolve: (host: string) => Promise<{ address: string; family: number }[]> = (host) =>
		lookupName(host, { all: true }),
): Promise<{ address: string; family: number }> {
	const name = host.replace(/^\[|\]$/g, '');
	const family = isIP(name);
	let found;
	try {
		found = family ? [{ address: name, family }] : await resolve(name);
	} catch {
		throw new DownloadError('The server was not found');
	}
	if (!found[0]) throw new DownloadError('The server was not found');
	if (!found.every(({ address }) => isPublicAddress(address))) throw new DownloadError(CLOSED);
	return found[0];
}

export interface Answer {
	status: number;
	location?: string | undefined;
	/** Seconds, or a date that is not looked at. */
	retryAfter?: string | undefined;
	body: Readable;
}
export type Ask = (url: URL, signal: AbortSignal) => Promise<Answer>;

/** Connects to the address that was checked, so a name cannot change its mind in between. */
const ask: Ask = async (url, signal) => {
	const server = await resolvePublic(url.hostname);
	const response = await new Promise<IncomingMessage>((resolve, reject) => {
		get(
			url,
			{
				agent: false,
				signal,
				headers: { 'user-agent': 'SnagaCMS', accept: '*/*' },
				lookup: (_, options, done) =>
					options.all ? done(null, [server]) : done(null, server.address, server.family),
			},
			resolve,
		).on('error', reject);
	});
	return {
		status: response.statusCode ?? 0,
		location: response.headers.location,
		retryAfter: response.headers['retry-after'],
		body: response,
	};
};

/** Asked again when the server is busy. An old site is often a slow one. */
const MOST_TRIES = 3;
/** Seconds. The server can ask for more, but not for an hour. */
const PAUSES = [2, 8];
const LONGEST_PAUSE = 60;
export type Wait = (seconds: number, stop: AbortSignal) => Promise<void>;
const wait: Wait = (seconds, stop) => sleep(seconds * 1000, undefined, { signal: stop });

export type Download = (address: string, stop: AbortSignal) => Promise<ReadableStream<Uint8Array>>;

/** The server wants to be asked later. */
class BusyError extends DownloadError {
	seconds: number | undefined;
	constructor(status: number, retryAfter: string | undefined) {
		super(`The server answered with ${status}`);
		const seconds = Number(retryAfter);
		this.seconds = retryAfter && seconds >= 0 ? seconds : undefined;
	}
}

/** Each step of a redirect is checked like the first address. Throws `DownloadError`. */
export function createDownload(send: Ask = ask, pause: Wait = wait): Download {
	const once = downloadOnce(send);
	return async (address, stop) => {
		for (let tries = 1; ; tries++) {
			try {
				return await once(address, stop);
			} catch (error) {
				if (!(error instanceof BusyError) || tries === MOST_TRIES) throw error;
				await pause(Math.min(error.seconds ?? PAUSES[tries - 1]!, LONGEST_PAUSE), stop);
			}
		}
	};
}

const downloadOnce =
	(send: Ask): Download =>
	async (address, stop) => {
		const signal = AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT)]);
		let url = new URL(address);
		for (let step = 0; step <= MOST_REDIRECTS; step++) {
			if (url.protocol !== 'https:') throw new DownloadError('The address is not https://');
			if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) await resolvePublic(url.hostname);
			let answer: Answer;
			try {
				answer = await send(url, signal);
			} catch (error) {
				if (error instanceof DownloadError || stop.aborted) throw error;
				throw new DownloadError('The server does not answer');
			}
			const { status, location, body } = answer;
			if (status === 200) return Readable.toWeb(body) as ReadableStream<Uint8Array>;
			body.destroy();
			if (status === 429 || status === 503) throw new BusyError(status, answer.retryAfter);
			if (status < 300 || status >= 400 || !location) {
				throw new DownloadError(
					status === 404 || status === 410
						? 'The file was not found'
						: `The server answered with ${status}`,
				);
			}
			if (!URL.canParse(location, url)) throw new DownloadError('The redirect leads nowhere');
			url = new URL(location, url);
		}
		throw new DownloadError('The address redirects too many times');
	};
