import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { z } from 'zod';
import type { DiskConfig, SnagaConfig } from '../../index.ts';
import { isMissing, listFiles, readYamlCached, writeFileAtomic } from '../storage/files.ts';
import { readKeys, S3Disk } from './s3.ts';
import { errorLog } from '../log.ts';
import { KEEP } from '../storage/files.ts';

const logError = errorLog('Disks');

/** Everything below a folder, with paths inside it. */
export interface Listing {
	/** With a stamp that changes with the contents, where the disk gives one. */
	files: Map<string, string | undefined>;
	folders: string[];
}

/**
 * Where files of containers are kept. Paths are inside the disk, with `/`. Whoever calls has checked
 * them. A file appears whole or not at all.
 */
export interface Disk {
	readonly handle: string;
	readonly title: string;
	readonly driver: DiskConfig['driver'];
	/** To compare with other disks: two of them can lie in each other. */
	readonly location: string;
	/** `stale` takes what was there a moment ago when the disk is slow or does not answer. */
	list(folder: string, options?: { stale?: boolean }): Promise<Listing>;
	/** What is right in the folder, hidden ones too. */
	names(folder: string): Promise<string[]>;
	read(path: string): Promise<Buffer | undefined>;
	/** For lists: reads a description again only after its stamp changed. */
	describe<T>(
		path: string,
		stamp: string | undefined,
		schema: z.ZodType<T>,
	): Promise<T | undefined>;
	write(path: string, data: string | Uint8Array): Promise<void>;
	/** A path on the server for a file on its way to this disk. */
	temporary(): Promise<string>;
	/** Takes the file from the server. */
	put(local: string, path: string): Promise<void>;
	copy(from: string, to: string): Promise<void>;
	move(from: string, to: string): Promise<void>;
	remove(path: string): Promise<void>;
	makeFolder(folder: string): Promise<void>;
	moveFolder(from: string, to: string): Promise<void>;
	/** Fails when something came into the folder meanwhile. */
	removeEmptyFolder(folder: string): Promise<void>;
	removeAll(folder: string): Promise<void>;
	/** The path on the server, when the disk is a folder of it. */
	local(path: string): string | undefined;
	/** Brings a file to the server. */
	download(path: string, local: string): Promise<void>;
}

/** The folder `assets` of the site. It is always there. */
export const SITE_DISK = 'site';

class LocalDisk implements Disk {
	readonly driver = 'local';
	readonly handle: string;
	readonly title: string;
	readonly location: string;
	readonly #base: string;
	constructor(handle: string, title: string, base: string) {
		this.handle = handle;
		this.title = title;
		this.#base = base;
		this.location = `file://${base.split(sep).join('/')}`;
	}
	local(path: string): string {
		return join(this.#base, ...path.split('/').filter(Boolean));
	}
	async list(folder: string): Promise<Listing> {
		const top = this.local(folder);
		const items = await readdir(top, { recursive: true, withFileTypes: true }).catch((error) => {
			if (isMissing(error)) return [];
			throw error;
		});
		const listing: Listing = { files: new Map(), folders: [] };
		for (const item of items) {
			const path = relative(top, join(item.parentPath, item.name)).split(sep).join('/');
			if (item.isDirectory()) listing.folders.push(path);
			else if (item.isFile()) listing.files.set(path, undefined);
		}
		return listing;
	}
	names(folder: string) {
		return listFiles(this.local(folder));
	}
	read(path: string) {
		return readFile(this.local(path)).catch((error: unknown) => {
			if (isMissing(error)) return undefined;
			throw error;
		});
	}
	async describe<T>(path: string, _: string | undefined, schema: z.ZodType<T>) {
		return (await readYamlCached(this.local(path), schema))?.data;
	}
	write(path: string, data: string | Uint8Array) {
		return writeFileAtomic(this.local(path), data);
	}
	async temporary() {
		await mkdir(this.#base, { recursive: true });
		return join(this.#base, `.${randomUUID()}.tmp`);
	}
	async put(local: string, path: string) {
		await mkdir(dirname(this.local(path)), { recursive: true });
		await rename(local, this.local(path));
	}
	async copy(from: string, to: string) {
		const temporary = await this.temporary();
		try {
			await copyFile(this.local(from), temporary);
			await this.put(temporary, to);
		} finally {
			await rm(temporary, { force: true });
		}
	}
	move(from: string, to: string) {
		return this.put(this.local(from), to);
	}
	remove(path: string) {
		return rm(this.local(path), { force: true });
	}
	async makeFolder(folder: string) {
		await mkdir(this.local(folder), { recursive: true });
		await writeFile(join(this.local(folder), KEEP), '');
	}
	moveFolder(from: string, to: string) {
		return rename(this.local(from), this.local(to));
	}
	async removeEmptyFolder(folder: string) {
		const path = this.local(folder);
		await rm(join(path, KEEP), { force: true });
		try {
			await rmdir(path);
		} catch (error) {
			await writeFile(join(path, KEEP), '').catch(logError);
			throw error;
		}
	}
	removeAll(folder: string) {
		return rm(this.local(folder), { recursive: true, force: true });
	}
	async download(path: string, local: string) {
		await copyFile(this.local(path), local);
	}
}

const registry = new Map<string, ReadonlyMap<string, Disk>>();

const siteDisk = (root: string) => new LocalDisk(SITE_DISK, 'Site folder', resolve(root, 'assets'));

/** Makes the disks of `snaga.config.ts` known. Throws when one has no keys. */
export function openDisks(
	root: string,
	config: Pick<SnagaConfig, 'disks'>,
	env: NodeJS.ProcessEnv = process.env,
): void {
	const disks = new Map<string, Disk>([[SITE_DISK, siteDisk(root)]]);
	for (const [handle, disk] of Object.entries(config.disks ?? {})) {
		disks.set(
			handle,
			disk.driver === 'local'
				? new LocalDisk(handle, disk.title, resolve(root, disk.path))
				: new S3Disk(handle, disk, readKeys(handle, env), join(root, 'data/tmp')),
		);
	}
	registry.set(root, disks);
}

/** All disks of a site, its own folder first. */
export function disksOf(root: string): ReadonlyMap<string, Disk> {
	let disks = registry.get(root);
	if (!disks) registry.set(root, (disks = new Map([[SITE_DISK, siteDisk(root)]])));
	return disks;
}
