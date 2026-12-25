import { createHmac, randomUUID } from 'node:crypto';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { z } from 'zod';
import type { DiskConfig } from '../../index.ts';
import type { Disk, Listing } from './disks.ts';
import { KEEP } from '../storage/files.ts';
import { hashOf, parseYaml } from '../storage/files.ts';
import { hashOfFile } from './images.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Disks');

type S3Config = Extract<DiskConfig, { driver: 's3' }>;
interface S3Keys {
	id: string;
	secret: string;
}

/** The text is for people in the admin: it never has more than the title and the code of S3. */
export class DiskError extends Error {
	override name = 'DiskError';
}

/** `DISK_<HANDLE>_KEY` and `DISK_<HANDLE>_SECRET`. The config itself never holds them. */
export function readKeys(handle: string, env: NodeJS.ProcessEnv): S3Keys {
	const name = `DISK_${handle.toUpperCase()}`;
	const id = env[`${name}_KEY`];
	const secret = env[`${name}_SECRET`];
	if (!id || !secret) {
		throw new Error(`The disk ${handle} needs ${name}_KEY and ${name}_SECRET, see .env.example`);
	}
	return { id, secret };
}

const encode = (text: string) =>
	encodeURIComponent(text).replace(
		/[!'()*]/g,
		(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
	);
const encodePath = (path: string) => path.split('/').map(encode).join('/');
const hmac = (key: string | Buffer, text: string) =>
	createHmac('sha256', key).update(text).digest();

interface Signed {
	method: string;
	/** Its path and query are already encoded as `encode` does it. */
	url: URL;
	headers: Record<string, string>;
	/** Of the body. S3 refuses a body that is another one, so half a file is never kept. */
	hash: string;
}
/** AWS Signature Version 4. All given headers are signed. */
export function sign(
	{ method, url, headers, hash }: Signed,
	{ id, secret }: S3Keys,
	region: string,
	now = new Date(),
): Record<string, string> {
	const time = now.toISOString().replace(/[-:]|\.\d+/g, '');
	const day = time.slice(0, 8);
	const all: Record<string, string> = {
		...headers,
		host: url.host,
		'x-amz-content-sha256': hash,
		'x-amz-date': time,
	};
	const names = Object.keys(all).sort();
	const signedNames = names.join(';');
	const request = [
		method,
		url.pathname,
		url.search.slice(1).split('&').sort().join('&'),
		...names.map((name) => `${name}:${all[name]!.trim()}`),
		'',
		signedNames,
		hash,
	].join('\n');
	const scope = `${day}/${region}/s3/aws4_request`;
	const text = ['AWS4-HMAC-SHA256', time, scope, hashOf(request)].join('\n');
	const key = [day, region, 's3', 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secret}`);
	const signature = hmac(key, text).toString('hex');
	// `fetch` sets the host itself.
	const { host: _, ...sent } = all;
	return {
		...sent,
		authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${signedNames}, Signature=${signature}`,
	};
}

const tagIn = (xml: string, tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1];

/** Runs at most `limit` jobs at a time. */
function pool(limit: number) {
	let running = 0;
	const waiting: (() => void)[] = [];
	return async <T>(job: () => Promise<T>): Promise<T> => {
		if (running >= limit) await new Promise<void>((next) => waiting.push(next));
		else running++;
		try {
			return await job();
		} finally {
			const next = waiting.shift();
			if (next) next();
			else running--;
		}
	};
}

const SMALL = 10_000;
const LARGE = 10 * 60_000;
/** How long a listing is good. Changes made here show at once, others within this time. */
const FRESH = 10_000;

interface Request {
	query?: Record<string, string>;
	headers?: Record<string, string>;
	body?: Blob;
	hash?: string;
	timeout?: number;
}
interface Known {
	at: number;
	listing: Listing | undefined;
	error: unknown;
	/** Something was written here after it. */
	isPast: boolean;
}

/** One permanent process writes here, as everywhere in the CMS, so it knows when a list is old. */
export class S3Disk implements Disk {
	readonly driver = 's3';
	readonly handle: string;
	readonly title: string;
	readonly location: string;
	readonly #keys: S3Keys;
	readonly #region: string;
	readonly #bucket: string;
	readonly #prefix: string;
	readonly #temporary: string;
	readonly #lists = new Map<string, Known>();
	readonly #loading = new Map<string, Promise<Listing>>();
	readonly #described = new Map<string, { stamp: string | undefined; data: unknown }>();
	readonly #reading = pool(16);
	readonly #writing = pool(8);

	constructor(
		handle: string,
		{ title, endpoint, region, bucket, prefix }: S3Config,
		keys: S3Keys,
		temporary: string,
	) {
		this.handle = handle;
		this.title = title;
		this.#keys = keys;
		this.#region = region ?? 'us-east-1';
		const base = (endpoint ?? `https://s3.${this.#region}.amazonaws.com`).replace(/\/+$/, '');
		this.#bucket = `${base}/${bucket}`;
		this.#prefix = prefix ? `${prefix}/` : '';
		this.location = `${this.#bucket}/${prefix ?? ''}`.replace(/\/$/, '');
		this.#temporary = temporary;
	}

	local(): undefined {
		return undefined;
	}

	/** Undefined for a missing file. The answer to anything else that failed is a `DiskError`. */
	async #send(method: string, key: string, options: Request = {}): Promise<Response | undefined> {
		const { query = {}, headers = {}, body, hash = hashOf(''), timeout = SMALL } = options;
		const url = new URL(key ? `${this.#bucket}/${encodePath(key)}` : this.#bucket);
		url.search = Object.entries(query)
			.map(([name, value]) => `${encode(name)}=${encode(value)}`)
			.join('&');
		for (let isLast = false; ; isLast = true) {
			let response: Response;
			try {
				response = await fetch(url, {
					method,
					headers: sign({ method, url, headers, hash }, this.#keys, this.#region),
					...(body && { body }),
					redirect: 'manual',
					signal: AbortSignal.timeout(timeout),
				});
			} catch (cause) {
				// Every request here gives the same when it is repeated.
				const isSlow = cause instanceof Error && cause.name === 'TimeoutError';
				if (!isLast && !isSlow) continue;
				throw new DiskError(`The disk “${this.title}” does not answer`, { cause });
			}
			if (response.ok) return response;
			// The whole answer can name the key, so only the code goes on.
			const code = tagIn(await response.text().catch(() => ''), 'Code');
			if (!isLast && (response.status >= 500 || response.status === 429)) {
				await new Promise((wait) => setTimeout(wait, 200));
				continue;
			}
			if (response.status === 404 && code !== 'NoSuchBucket') return undefined;
			throw this.#problem(response.status, code);
		}
	}
	#problem(status: number, code: string | undefined): DiskError {
		const known = code && /^\w{1,60}$/.test(code) ? ` ${code}` : '';
		const reason =
			status === 403
				? 'refused the keys of the CMS'
				: code === 'NoSuchBucket'
					? 'has no such bucket'
					: 'answered with an error';
		return new DiskError(`The disk “${this.title}” ${reason} (${status}${known})`);
	}
	/** The body can break off too. */
	async #body<T>(read: () => Promise<T>): Promise<T> {
		try {
			return await read();
		} catch (cause) {
			throw new DiskError(`The connection to the disk “${this.title}” broke off`, { cause });
		}
	}
	/** Also after a failure: nobody knows what S3 did before the connection broke. */
	async #change<T>(job: () => Promise<T>): Promise<T> {
		try {
			return await job();
		} finally {
			for (const known of this.#lists.values()) known.isPast = true;
			this.#loading.clear();
		}
	}

	/** `delimiter` stops at the first level. */
	async #keysIn(folder: string, delimiter = ''): Promise<Map<string, string>> {
		const prefix = `${this.#prefix}${folder}/`;
		const found = new Map<string, string>();
		let token: string | undefined;
		do {
			const response = await this.#send('GET', '', {
				query: {
					'list-type': '2',
					'encoding-type': 'url',
					prefix,
					...(delimiter && { delimiter }),
					...(token && { 'continuation-token': token }),
				},
			});
			const xml = response && (await this.#body(() => response.text()));
			if (!xml?.includes('<ListBucketResult')) throw this.#problem(response?.status ?? 404, '');
			const add = (key: string | undefined, stamp: string) => {
				const path = key && decodeURIComponent(key.replaceAll('+', '%20')).slice(prefix.length);
				if (path) found.set(path, stamp);
			};
			for (const [, item = ''] of xml.matchAll(/<Contents>([^]*?)<\/Contents>/g)) {
				add(tagIn(item, 'Key'), tagIn(item, 'ETag') ?? '');
			}
			for (const [, item = ''] of xml.matchAll(/<CommonPrefixes>([^]*?)<\/CommonPrefixes>/g)) {
				add(tagIn(item, 'Prefix'), '');
			}
			const next = tagIn(xml, 'NextContinuationToken');
			token = tagIn(xml, 'IsTruncated') === 'true' && next ? unescapeXml(next) : undefined;
		} while (token);
		return found;
	}

	#load(folder: string): Promise<Listing> {
		const running = this.#loading.get(folder);
		if (running) return running;
		const before = this.#lists.get(folder)?.listing;
		const isCurrent = () => this.#loading.get(folder) === loading;
		const loading: Promise<Listing> = this.#keysIn(folder)
			.then((files) => {
				const folders = new Set<string>();
				for (const path of files.keys()) {
					const parts = path.split('/').slice(0, -1);
					parts.forEach((_, index) => folders.add(parts.slice(0, index + 1).join('/')));
					// Some tools make a folder as an empty file with a slash at the end.
					if (path.endsWith('/')) files.delete(path);
				}
				const listing = { files, folders: [...folders] };
				const isPast = !isCurrent();
				this.#lists.set(folder, { at: Date.now(), listing, error: undefined, isPast });
				return listing;
			})
			.catch((error: unknown) => {
				this.#lists.set(folder, {
					at: Date.now(),
					listing: before,
					error,
					isPast: !isCurrent(),
				});
				throw error;
			})
			.finally(() => {
				if (isCurrent()) this.#loading.delete(folder);
			});
		this.#loading.set(folder, loading);
		return loading;
	}
	async list(folder: string, { stale = false } = {}): Promise<Listing> {
		const known = this.#lists.get(folder);
		if (known && !known.isPast && Date.now() - known.at < FRESH) {
			if (known.listing && (stale || !known.error)) return known.listing;
			// A visitor does not wait again for a disk that just gave no answer.
			if (stale) throw known.error;
		}
		const loading = this.#load(folder);
		if (!stale || !known?.listing) return loading;
		if (known.isPast) return loading.catch(() => known.listing!);
		loading.catch(logError);
		return known.listing;
	}
	async names(folder: string) {
		return [...(await this.#keysIn(folder, '/')).keys()].map((name) => name.replace(/\/$/, ''));
	}
	read(path: string) {
		return this.#reading(async () => {
			const response = await this.#send('GET', this.#prefix + path);
			return response && this.#body(async () => Buffer.from(await response.arrayBuffer()));
		});
	}
	async describe<T>(path: string, stamp: string | undefined, schema: z.ZodType<T>) {
		const known = this.#described.get(path);
		if (stamp && known?.stamp === stamp) return known.data as T;
		const bytes = await this.read(path);
		if (!bytes) return undefined;
		const data = parseYaml(bytes, `${this.handle}:${path}`, schema);
		if (stamp) this.#described.set(path, { stamp, data });
		return data;
	}

	async write(path: string, data: string | Uint8Array) {
		const body = new Blob([typeof data === 'string' ? data : new Uint8Array(data)]);
		await this.#change(() => this.#store(path, { body, hash: hashOf(data) }));
	}
	async temporary() {
		await mkdir(this.#temporary, { recursive: true });
		return join(this.#temporary, randomUUID());
	}
	async put(local: string, path: string) {
		const hash = await hashOfFile(local);
		const body = await openAsBlob(local);
		await this.#change(() => this.#store(path, { body, hash, timeout: LARGE }));
	}
	async #store(path: string, options: Request) {
		if (!(await this.#send('PUT', this.#prefix + path, options))) throw this.#problem(404, '');
	}
	copy(from: string, to: string) {
		return this.#change(() => this.#copy(from, to));
	}
	async #copy(from: string, to: string) {
		const bucket = new URL(this.#bucket).pathname;
		const response = await this.#send('PUT', this.#prefix + to, {
			headers: { 'x-amz-copy-source': `${bucket}/${encodePath(this.#prefix + from)}` },
			timeout: LARGE,
		});
		// A copy can fail after S3 already answered that all is well.
		const xml = response && (await this.#body(() => response.text()));
		if (!xml?.includes('<CopyObjectResult')) {
			throw this.#problem(response?.status ?? 404, xml && tagIn(xml, 'Code'));
		}
	}
	/** S3 has no move. Until the end the file is in the old place, so it is never in none. */
	async move(from: string, to: string) {
		await this.#change(async () => {
			try {
				await this.#copy(from, to);
				await this.#remove(from);
			} catch (error) {
				// The answer to the removal can get lost on its way. Then the new place has the only copy.
				const isThere = await this.names(from.split('/').slice(0, -1).join('/'))
					.then((names) => names.includes(from.split('/').at(-1)!))
					.catch(() => false);
				if (isThere) await this.#remove(to).catch(() => undefined);
				throw error;
			}
		});
	}
	remove(path: string) {
		return this.#change(() => this.#remove(path));
	}
	async #remove(path: string) {
		await this.#send('DELETE', this.#prefix + path);
	}
	makeFolder(folder: string) {
		return this.write(`${folder}/${KEEP}`, '');
	}
	/** The new folder is complete before the old one goes. */
	async moveFolder(from: string, to: string) {
		await this.#change(async () => {
			const paths = [...(await this.#keysIn(from)).keys()];
			const inAll = (job: (path: string) => Promise<unknown>) =>
				Promise.all(paths.map((path) => this.#writing(() => job(path))));
			try {
				await inAll((path) => this.#copy(`${from}/${path}`, `${to}/${path}`));
			} catch (error) {
				await inAll((path) => this.#remove(`${to}/${path}`).catch(() => undefined));
				throw error;
			}
			await inAll((path) => this.#remove(`${from}/${path}`));
		});
	}
	async removeEmptyFolder(folder: string) {
		const names = await this.names(folder);
		if (names.some((name) => name !== KEEP)) throw new DiskError('The folder is not empty');
		await this.remove(`${folder}/${KEEP}`);
	}
	async removeAll(folder: string) {
		await this.#change(async () => {
			const paths = [...(await this.#keysIn(folder)).keys()];
			await Promise.all(
				paths.map((path) => this.#writing(() => this.#remove(`${folder}/${path}`))),
			);
		});
	}
	async download(path: string, local: string) {
		const response = await this.#send('GET', this.#prefix + path, { timeout: LARGE });
		if (!response?.body) throw new DiskError(`The disk “${this.title}” lost this file`);
		const { body } = response;
		try {
			await this.#body(() =>
				pipeline(
					Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
					createWriteStream(local, { flags: 'wx' }),
				),
			);
		} catch (error) {
			await rm(local, { force: true });
			throw error;
		}
	}
}

const unescapeXml = (text: string) =>
	text
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&#34;', '"')
		.replaceAll('&amp;', '&');
