import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { errorLog } from '../log.ts';
import type { StoredFile } from './files-types.ts';

const logError = errorLog('Content');

export const hashOf = (contents: string | Uint8Array) =>
	createHash('sha256').update(contents).digest('hex');

export const isMissing = (error: unknown) =>
	error instanceof Error && 'code' in error && error.code === 'ENOENT';

/** Returns undefined when the file does not exist. Any other failure names the file and throws. */
export async function readYaml<T>(
	path: string,
	schema: z.ZodType<T>,
): Promise<StoredFile<T> | undefined> {
	let bytes: Buffer;
	let modified: number;
	try {
		await using file = await open(path);
		modified = (await file.stat()).mtimeMs;
		bytes = await file.readFile();
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
	return { data: parseYaml(bytes, path, schema), version: hashOf(bytes), modified };
}

/** Somebody has to repair the file by hand: a conflict of Git was left in it, for example. */
export class InvalidFileError extends Error {
	readonly file: string;
	constructor(file: string, reason: string, cause: unknown) {
		super(`Invalid file ${file}\n${reason}`, { cause });
		this.file = file;
	}
}
/**
 * The trouble is in this one file. A full disk or too many open files are not: the next file would
 * fail too, and then everything would look deleted.
 */
export const isBrokenFile = (error: unknown): boolean =>
	error instanceof InvalidFileError ||
	(error instanceof Error &&
		'code' in error &&
		(error.code === 'EACCES' || error.code === 'EISDIR'));

function refuseLoops(value: unknown, around: ReadonlySet<unknown> = new Set()): void {
	if (typeof value !== 'object' || value === null) return;
	if (around.has(value)) throw new Error('A value contains itself');
	const inside = new Set(around).add(value);
	for (const one of Object.values(value)) refuseLoops(one, inside);
}

/** `name` is for the message about a broken file. */
export function parseYaml<T>(bytes: Buffer, name: string, schema: z.ZodType<T>): T {
	try {
		const text = bytes.toString('utf8');
		const data: unknown = parse(text);
		// Only an alias of YAML can put a value inside itself, and then nothing could read it.
		if (text.includes('*')) refuseLoops(data);
		return schema.parse(data);
	} catch (error) {
		const reason = error instanceof z.ZodError ? z.prettifyError(error) : String(error);
		throw new InvalidFileError(name, reason, error);
	}
}

interface CachedFile {
	stamp: string;
	file?: StoredFile<unknown>;
	/** Why the file cannot be read. */
	error?: InvalidFileError;
}
const cache = new Map<string, CachedFile>();
export const cachedFiles = () => cache.size;
/** They are read again when somebody needs them. */
export const forgetFiles = () => cache.clear();

export function freeze(value: unknown): void {
	if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
	Object.freeze(value);
	for (const one of Object.values(value)) freeze(one);
}

/**
 * For lists and public pages: parses a file again only after it changed. Before a write use
 * `readYaml`, which always compares the contents. A path must always come with the same schema, and
 * the result is shared, so it is frozen.
 */
export async function readYamlCached<T>(
	path: string,
	schema: z.ZodType<T>,
): Promise<StoredFile<T> | undefined> {
	let stamp: string;
	let changed: number;
	try {
		const { ino, size, mtimeMs, ctimeMs } = await stat(path);
		stamp = `${ino} ${size} ${mtimeMs} ${ctimeMs}`;
		changed = ctimeMs;
	} catch (error) {
		if (!isMissing(error)) throw error;
		cache.delete(path);
		return undefined;
	}
	const known = cache.get(path);
	if (known?.stamp === stamp) {
		if (known.error) throw known.error;
		return known.file as StoredFile<T>;
	}
	// Two edits in one tick of the file system clock look the same, so a fresh file is not kept.
	const keep = (result: Omit<CachedFile, 'stamp'>) =>
		Date.now() - changed > 1000 ? cache.set(path, { stamp, ...result }) : cache.delete(path);
	try {
		const file = await readYaml(path, schema);
		freeze(file);
		if (file) keep({ file });
		else cache.delete(path);
		return file;
	} catch (error) {
		if (error instanceof InvalidFileError) keep({ error });
		throw error;
	}
}

const logged = new WeakSet<object>();
/** A broken file is met on every visit, and one line about it is enough. */
export function logBrokenFile(error: unknown): void {
	if (!isBrokenFile(error)) throw error;
	if (logged.has(error as object)) return;
	logged.add(error as object);
	logError(error);
}

/** One broken file must not close the site or a list: it is the same as if it was not there. */
export const readOrSkip: typeof readYaml = (path, schema) =>
	readYamlCached(path, schema).catch((error: unknown) => void logBrokenFile(error));

/** For visitors: only what is published. Drafts are not even opened. */
export const readPublic: typeof readYaml = async (path, schema) =>
	path.endsWith('.draft.yaml') ? undefined : readOrSkip(path, schema);

export async function listFiles(directory: string): Promise<string[]> {
	try {
		return (await readdir(directory)).sort();
	} catch (error) {
		if (isMissing(error)) return [];
		throw error;
	}
}

/** Writes a neighbour and renames it over the target, so readers never see a partial file. */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
	try {
		await writeFile(temporary, data, { flag: 'wx', flush: true });
		await rename(temporary, path);
		changes++;
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}

/** Some files have the change and could not be put back. */
export class HalfChangedError extends Error {
	override name = 'HalfChangedError';
}
/** The file is not what the change was made from. */
export class FileChangedError extends Error {
	override name = 'FileChangedError';
}

export interface FileEdit {
	path: string;
	/** Of the file that `text` was made from. Undefined: there was no file. */
	version: string | undefined;
	text: string;
}
/**
 * Writes all of the files or none: when one fails, those before it get their contents back.
 * `finish` is a last step that belongs to the same change. Runs inside the write queue.
 */
export async function writeAll(edits: readonly FileEdit[], finish?: () => unknown): Promise<void> {
	const plan: { path: string; before: Buffer | undefined; text: string }[] = [];
	for (const { path, version, text } of edits) {
		const before = await readFile(path).catch((error: unknown) => {
			if (isMissing(error)) return undefined;
			throw error;
		});
		if ((before && hashOf(before)) !== version) throw new FileChangedError(`${path} changed`);
		plan.push({ path, before, text });
	}
	const written: typeof plan = [];
	try {
		for (const edit of plan) {
			await writeFileAtomic(edit.path, edit.text);
			written.push(edit);
		}
		await finish?.();
	} catch (error) {
		try {
			for (const { path, before } of written.reverse()) {
				if (before) await writeFileAtomic(path, before);
				else await rm(path);
			}
		} catch (cause) {
			throw new HalfChangedError('Some files were not put back', { cause });
		}
		throw error;
	}
}

let changes = 0;
let unfinished = 0;
/**
 * Different after every change that this process made. Undefined while one is being made. What
 * people and Git change in the files is not counted.
 */
export const changeMark = (): number | undefined => (unfinished > 0 ? undefined : changes);

let lastWrite: Promise<unknown> = Promise.resolve();
/** The change that the current code is a part of. */
const running = new AsyncLocalStorage<{ isOver: boolean }>();

/**
 * Runs content changes one at a time. A change reads the current files, checks them and writes;
 * nothing else in this process may write in between. A change inside another one is a part of it.
 */
export function inWriteQueue<T>(change: () => Promise<T>): Promise<T> {
	const outer = running.getStore();
	if (outer && !outer.isOver) return change();
	const own = { isOver: false };
	const result = lastWrite.then(() => {
		unfinished++;
		return running.run(own, change).finally(() => {
			own.isOver = true;
			unfinished--;
			changes++;
		});
	});
	lastWrite = result.catch(() => undefined);
	return result;
}

/** Git and S3 do not keep empty folders. */
export const KEEP = '.gitkeep';
