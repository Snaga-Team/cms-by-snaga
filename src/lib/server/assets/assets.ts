import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { stringify } from 'yaml';
import { z } from 'zod';
import {
	assetIdPattern,
	assetTypeNames,
	assetTypes,
	formatSize,
	FONT_ADVICE,
	isFont,
	isImage,
	type AssetType,
} from '../../asset-types.ts';
import { disksOf, SITE_DISK, type Disk } from './disks.ts';
import { inWriteQueue, listFiles, readYamlCached } from '../storage/files.ts';
import { plainEdit, type ImageEdit, type Size } from '../../image-edit.ts';
import {
	DamagedFileError,
	detectType,
	editSchema,
	hashOfFile,
	hashPattern,
	isAnimated,
	lookOf,
	originalCopy,
	prepareVariants,
	readDimensions,
	readVariant,
	type Contents,
	type Variant,
	type VariantFormat,
} from './images.ts';
import { isOtherFont, readFont } from './fonts.ts';
import { DiskError } from './s3.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Assets');

/** No dots, so a folder is never taken for a file, and no separators. */
export const folderNameSchema = z
	.string()
	.trim()
	.normalize('NFC')
	.min(1, 'Folder name is required')
	.max(60, 'Folder name is too long')
	.regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u, 'Use letters, digits, spaces, - and _');
/** A folder on a disk, such as `images/press`. */
export const rootSchema = z
	.string()
	.transform((path) => path.trim().replace(/^\/+|\/+$/g, ''))
	.pipe(
		z
			.string()
			.min(1, 'Root folder is required')
			.max(200, 'The path is too long')
			.refine(
				(path) => path.split('/').every((name) => folderNameSchema.safeParse(name).data === name),
				'Use folder names with letters, digits, spaces, - and _, divided by /',
			),
	);

export const containerSchema = z.strictObject({
	title: z.string().min(1),
	types: z.array(z.enum(assetTypeNames)).min(1),
	/** The largest file, in megabytes. */
	maxSize: z.number().positive(),
	/** Handle of a disk of `snaga.config.ts`. The folder `assets` of the site when missing. */
	disk: z.string().optional(),
	/** The folder on the disk. The same as the handle when missing. */
	root: rootSchema.optional(),
	/** What the site gets from new pictures. WebP when missing. */
	format: z.enum(['webp', 'avif']).optional(),
});
/** Where files of one kind are kept: `assets/<handle>.yaml`, and a folder on a disk. */
export type Container = z.infer<typeof containerSchema> & {
	handle: string;
	disk: string;
	root: string;
};

const weightSchema = z.number().int().min(1).max(1000);
const fontSchema = z.strictObject({
	family: z.string().optional(),
	minWeight: weightSchema,
	maxWeight: weightSchema,
	style: z.enum(['normal', 'italic']),
});

/** Lies next to the file as `<name>.yaml`. The id stays when the file is renamed or moved. */
export const assetSchema = z.strictObject({
	id: z.string().regex(assetIdPattern),
	type: z.enum(assetTypeNames),
	size: z.number().int().nonnegative(),
	hash: z.string().regex(hashPattern),
	width: z.number().int().positive().optional(),
	height: z.number().int().positive().optional(),
	/** What was done to the picture. The file itself stays the original. */
	edit: editSchema.optional(),
	/** The last change of the contents or of the edit. */
	changed: z.iso.datetime().optional(),
	changedBy: z.string().optional(),
	/** Texts by locale. An empty one takes the text of the origin locale. */
	title: z.record(z.string(), z.string()).optional(),
	description: z.record(z.string(), z.string()).optional(),
	/** What the picture shows. */
	alt: z.record(z.string(), z.string()).optional(),
	/** Read from a font file. */
	font: fontSchema.optional(),
	created: z.iso.datetime(),
	author: z.string().optional(),
});
export type Asset = z.infer<typeof assetSchema> & {
	container: string;
	/** Path inside the container, `''` for its top. */
	folder: string;
	name: string;
};

interface Library {
	/** Paths of all folders, parents first. */
	folders: string[];
	assets: Asset[];
}

/** The reason is meant for the person who uploads. */
export class UploadError extends Error {
	readonly code: 'unsupported' | 'font' | 'too-large' | 'empty' | 'same';
	constructor(code: UploadError['code'], message: string) {
		super(message);
		this.code = code;
	}
}

export const containerOf = (handle: string, data: z.infer<typeof containerSchema>): Container => ({
	disk: SITE_DISK,
	root: handle,
	...data,
	handle,
});
export async function listContainers(root: string): Promise<Container[]> {
	const containers: Container[] = [];
	for (const file of await listFiles(join(root, 'assets'))) {
		const handle = /^([a-z0-9_-]+)\.yaml$/.exec(file)?.[1];
		if (!handle) continue;
		const definition = await readYamlCached(join(root, 'assets', file), containerSchema);
		if (definition) containers.push(containerOf(handle, definition.data));
	}
	return containers;
}

/** The disk is no longer in the config. */
class DiskGoneError extends DiskError {}
export class ContainerGoneError extends Error {
	override name = 'ContainerGoneError';
}

/** A container on its disk. */
export interface Store {
	disk: Disk;
	/** The path on the disk. Both parts come from the library or are checked. */
	at(folder: string, name?: string): string;
}
export function storeOf(root: string, container: Container): Store {
	const disk = disksOf(root).get(container.disk);
	if (!disk) {
		throw new DiskGoneError(`${container.title} is on the disk “${container.disk}”, which is gone`);
	}
	return {
		disk,
		at: (folder, name = '') => [container.root, folder, name].filter(Boolean).join('/'),
	};
}
export async function openStore(root: string, handle: string): Promise<Store> {
	const container = (await listContainers(root)).find((one) => one.handle === handle);
	if (!container) throw new ContainerGoneError('The container no longer exists');
	return storeOf(root, container);
}

/** Names that differ only in case are one name on some systems. */
export const sameName = (name: string) => name.normalize('NFC').toLowerCase();

/** `stale`: see `Disk`. For the site, which must not wait for a slow disk. */
interface Reading {
	stale?: boolean;
}

/** Everything in a container. A file without its description next to it is not an asset. */
export async function readLibrary(
	root: string,
	container: Container,
	reading?: Reading,
): Promise<Library> {
	const { disk, at } = storeOf(root, container);
	const listing = await disk.list(at(''), reading);
	const isShown = (path: string) => !path.split('/').some((part) => part.startsWith('.'));
	const folders = listing.folders.filter(isShown);
	const { files } = listing;
	const found = [...files.keys()].filter((path) => isShown(path) && files.has(`${path}.yaml`));
	const assets = await Promise.all(
		found.map(async (path): Promise<Asset | undefined> => {
			const note = `${path}.yaml`;
			const data = await disk.describe(at(note), files.get(note), assetSchema);
			const cut = path.lastIndexOf('/');
			return (
				data && {
					...data,
					container: container.handle,
					folder: path.slice(0, Math.max(cut, 0)),
					name: path.slice(cut + 1),
				}
			);
		}),
	);
	return {
		// `a/b` right after `a`, before `a-c`.
		folders: folders.sort((a, b) => {
			const [left, right] = [a.split('/'), b.split('/')];
			const at = left.findIndex((part, index) => part !== right[index]);
			return at < 0 ? left.length - right.length : left[at]!.localeCompare(right[at] ?? '', 'en');
		}),
		assets: assets.filter((asset) => asset !== undefined),
	};
}

/** The path from a request becomes safe here. */
const hasFolder = async (root: string, container: Container, folder: string) =>
	!folder || (await readLibrary(root, container)).folders.includes(folder);

type NewFolder = { folder: string } | { problem: 'no-parent' | 'taken' };

export function createFolder(
	root: string,
	container: Container,
	parent: string,
	name: string,
): Promise<NewFolder> {
	return inWriteQueue(async () => {
		if (!(await hasFolder(root, container, parent))) return { problem: 'no-parent' };
		const { disk, at } = storeOf(root, container);
		const taken = (await disk.names(at(parent))).map(sameName);
		if (taken.includes(sameName(name))) return { problem: 'taken' };
		await disk.makeFolder(at(parent, name));
		return { folder: parent ? `${parent}/${name}` : name };
	});
}

/** A name without its extension and without anything that means something in a path. */
export function cleanBase(base: string): string {
	const clean = base
		.normalize('NFC')
		.replace(/[\p{C}<>:"|?*/\\]/gu, '')
		.replace(/^[.\s]+|[.\s]+$/g, '');
	return [...clean].slice(0, 60).join('');
}

/** The name on disk for a sent file. */
function cleanName(name: string, type: AssetType): string {
	const { extension } = assetTypes[type];
	const last = name.normalize('NFC').split(/[/\\]/).pop() ?? '';
	const cut = last.lastIndexOf('.');
	const base = cleanBase(cut > 0 ? last.slice(0, cut) : last);
	const sent = last.slice(cut + 1).toLowerCase();
	const known = type === 'jpeg' && sent === 'jpeg' ? sent : extension;
	return `${base || 'file'}.${known}`;
}

export function freeName(name: string, taken: Set<string>): string {
	const cut = name.lastIndexOf('.');
	let free = name;
	for (let number = 2; taken.has(sameName(free)) || taken.has(sameName(`${free}.yaml`)); number++) {
		free = `${name.slice(0, cut)}-${number}${name.slice(cut)}`;
	}
	return free;
}

interface Upload {
	container: Container;
	folder: string;
	name: string;
	author: string;
	/** Add the file even when the library already has the same one. */
	copy: boolean;
	body: ReadableStream<Uint8Array> | null;
}
type Uploaded = { asset: Asset } | { existing: Asset } | { problem: 'no-folder' };

/**
 * Adds a file. It becomes visible in the last step, after it was received, checked and made ready
 * for the web. Until then it has a hidden name, which is removed on any failure.
 */
export async function uploadAsset(root: string, upload: Upload): Promise<Uploaded> {
	const { container, folder, body } = upload;
	if (!(await hasFolder(root, container, folder))) return { problem: 'no-folder' };
	const { disk, at } = storeOf(root, container);
	const temporary = await disk.temporary();
	try {
		const { hash, size } = await receive(body, temporary, container.maxSize * 1024 * 1024);
		const type = await requireType(temporary, container.types);
		if (!upload.copy) {
			const existing = await findByHash(root, hash);
			if (existing) return { existing };
		}
		const dimensions = await readDimensions(temporary, type);
		const font = isFont(type) ? await readFont(temporary) : undefined;
		const edit = dimensions && (await presetEdit(container, temporary, dimensions));
		if (isImage(type)) await prepareVariants(root, temporary, { hash, edit });

		return await inWriteQueue(async () => {
			// Both could change while the file was on its way.
			const existing = upload.copy ? undefined : await findByHash(root, hash);
			if (existing) return { existing };
			if (!(await hasFolder(root, container, folder))) return { problem: 'no-folder' };

			const taken = new Set((await disk.names(at(folder))).map(sameName));
			const name = freeName(cleanName(upload.name, type), taken);
			const data = {
				id: randomBytes(6).toString('hex'),
				type,
				size,
				hash,
				...dimensions,
				...(edit && { edit }),
				...(font && { font }),
				created: new Date().toISOString(),
				author: upload.author,
			};
			const path = at(folder, name);
			await placeFile(disk, path, stringify(data), () => disk.put(temporary, path));
			return { asset: { ...data, container: container.handle, folder, name } };
		});
	} finally {
		await rm(temporary, { force: true });
	}
}

/** The format of a sent file, if it is one of these. */
export async function requireType(path: string, types: readonly AssetType[]): Promise<AssetType> {
	const type = await detectType(path);
	if (type && types.includes(type)) return type;
	if (types.some(isFont) && (await isOtherFont(path))) {
		throw new UploadError('font', FONT_ADVICE);
	}
	throw new UploadError('unsupported', 'Unsupported format');
}

/** What the preset of the container does to a new picture. Undefined for WebP, which is usual. */
export async function presetEdit(
	{ format }: Container,
	path: string,
	size: Size,
): Promise<ImageEdit | undefined> {
	// AVIF would keep one frame of an animation.
	if (format !== 'avif' || (await isAnimated(path))) return undefined;
	return { ...plainEdit(size), format };
}

/** The description comes first: without the file next to it, it is ignored. */
export async function placeFile(
	disk: Disk,
	path: string,
	description: string | Uint8Array,
	bring: () => Promise<void>,
) {
	await disk.write(`${path}.yaml`, description);
	try {
		await bring();
	} catch (error) {
		// On S3 the file can be there although the answer got lost. Without its description nobody
		// would see it. Two copies of one file are sorted out by the cleaners.
		const names = await disk.names(dirname(path)).catch(() => [basename(path)]);
		if (!names.includes(basename(path))) await disk.remove(`${path}.yaml`).catch(logError);
		throw error;
	}
}

export async function receive(body: Upload['body'], path: string, limit: number) {
	const hash = createHash('sha256');
	let size = 0;
	const measure = new Transform({
		transform(chunk: Buffer, _, done) {
			size += chunk.length;
			if (size > limit) {
				done(new UploadError('too-large', `The file exceeds the ${formatSize(limit)} limit`));
				return;
			}
			hash.update(chunk);
			done(null, chunk);
		},
	});
	await pipeline(
		body ? Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]) : Readable.from([]),
		measure,
		createWriteStream(path, { flags: 'wx', flush: true }),
	);
	if (size === 0) throw new UploadError('empty', 'The file is empty');
	return { hash: hash.digest('hex'), size };
}

/**
 * Files of all containers that `take` accepts, until it says that this is enough. A disk that does
 * not answer only matters when the search did not end before.
 */
async function search(
	root: string,
	take: (asset: Asset) => 'enough' | void,
	reading?: Reading,
): Promise<{ error?: unknown }> {
	let problem: { error?: unknown } = {};
	for (const container of await listContainers(root)) {
		try {
			for (const asset of (await readLibrary(root, container, reading)).assets) {
				if (take(asset) === 'enough') return {};
			}
		} catch (error) {
			if (!(error instanceof DiskError)) throw error;
			problem = { error };
		}
	}
	return problem;
}

/** Everyone who sees one container sees all of them, so a match gives nothing away. */
async function findByHash(root: string, hash: string): Promise<Asset | undefined> {
	let found: Asset | undefined;
	const { error } = await search(root, (asset) => {
		if (asset.hash !== hash) return;
		found = asset;
		return 'enough';
	});
	// A second copy is no harm, so another disk does not stop an upload.
	if (error) logError(error);
	return found;
}

/**
 * Files by id, wherever they are now. A missing one is not in the answer. Throws when a disk does
 * not answer and may have it. With `stale` such a file is missing: a page without a picture is
 * better than none.
 */
export async function findAssets(
	root: string,
	ids: ReadonlySet<string>,
	reading?: Reading,
): Promise<Map<string, Asset>> {
	const found = new Map<string, Asset>();
	if (ids.size === 0) return found;
	const { error } = await search(
		root,
		(asset) => {
			// A file copied by hand has the id of the first one.
			if (ids.has(asset.id) && !found.has(asset.id)) found.set(asset.id, asset);
			return found.size === ids.size ? 'enough' : undefined;
		},
		reading,
	);
	if (error && !reading?.stale) throw error;
	if (error) logError(error);
	return found;
}

/** What the description next to the file says: where the file lies is not in it. */
export function describeAsset({ container: _, folder: __, name: ___, ...data }: Asset): string {
	return stringify(data);
}

/** Former originals of a file, by hash. */
export const versionsFolder = (id: string) => `.versions/${id}`;

/**
 * Where the original with this hash is on the disk. A kept version comes first: a replacement that
 * broke off on S3 can leave other contents in the place of the file.
 */
export async function findContents(
	root: string,
	asset: Asset,
	hash: string,
): Promise<{ disk: Disk; path: string } | undefined> {
	const { disk, at } = await openStore(root, asset.container);
	const folder = versionsFolder(asset.id);
	if ((await disk.names(folder)).includes(hash)) return { disk, path: `${folder}/${hash}` };
	return hash === asset.hash ? { disk, path: at(asset.folder, asset.name) } : undefined;
}

/**
 * The original as a file on the server. One from S3 stays in `data/images` until no file has these
 * contents, and it is only kept when it is what its description says. Undefined when it is nowhere.
 */
export async function localOriginal(
	root: string,
	asset: Asset,
	hash = asset.hash,
): Promise<string | undefined> {
	const copy = originalCopy(root, hash);
	if ((await listFiles(dirname(copy))).includes(basename(copy))) return copy;
	const found = await findContents(root, asset, hash);
	if (!found) return undefined;
	const { disk, path } = found;
	const local = disk.local(path);
	if (local) return local;

	const temporary = await disk.temporary();
	try {
		await disk.download(path, temporary);
		if ((await hashOfFile(temporary)) !== hash) {
			throw new DamagedFileError(`${path} is not what its description says`);
		}
		await mkdir(dirname(copy), { recursive: true });
		await rename(temporary, copy);
	} finally {
		await rm(temporary, { force: true });
	}
	return copy;
}
/** For a file that the library shows. */
export async function requireOriginal(root: string, asset: Asset): Promise<string> {
	const path = await localOriginal(root, asset);
	if (!path) throw new DamagedFileError(`No original of ${asset.name}`);
	return path;
}

/**
 * A smaller version of a picture of the library. Made again when `data/images` was cleaned or the
 * file came with Git from another server. Throws `DamagedFileError` if that is impossible.
 */
export async function openVariant(
	root: string,
	look: string,
	variant: Variant,
	format: VariantFormat = 'webp',
): Promise<Buffer<ArrayBuffer> | undefined> {
	const ready = await readVariant(root, look, variant, format);
	if (ready) return ready;
	let found: { asset: Asset; contents: Contents } | undefined;
	const { error } = await search(
		root,
		(asset) => {
			if (!isImage(asset.type)) return;
			const { hash, edit } = asset;
			// The editor shows the original of an edited picture.
			const contents = [{ hash, edit }, { hash }].find((item) => lookOf(item) === look);
			if (!contents) return;
			found = { asset, contents };
			return 'enough';
		},
		{ stale: true },
	);
	if (!found) {
		if (error) throw error;
		return undefined;
	}
	const { asset, contents } = found;
	const wanted = [{ variant, format }];
	await prepareVariants(root, await requireOriginal(root, asset), contents, wanted);
	return readVariant(root, look, variant, format);
}
