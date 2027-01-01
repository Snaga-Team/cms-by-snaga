import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { stringify } from 'yaml';
import { z } from 'zod';
import { assetIdPattern, isFont, isImage } from '../../asset-types.ts';
import { editProblem, plainEdit, sameEdit, type ImageEdit } from '../../image-edit.ts';
import type { Cleanup } from '../cleanup.ts';
import type { Project } from '../content/entry-types.ts';
import { eraseVersions, keepVersion, listVersions, readVersions } from './asset-versions.ts';
import {
	describeAsset,
	findAssets,
	findContents,
	freeName,
	listContainers,
	localOriginal,
	openStore,
	placeFile,
	presetEdit,
	readLibrary,
	receive,
	requireOriginal,
	requireType,
	sameName,
	storeOf,
	UploadError,
	versionsFolder,
} from './assets.ts';
import { assetSchema, type Asset, type Container } from './asset-schemas.ts';
import { DAY, KEPT_DAYS } from '../content/deleted.ts';
import { disksOf, type Disk, type Listing } from './disks.ts';
import { readFont } from './fonts.ts';
import { inWriteQueue } from '../storage/files.ts';
import {
	lookOf,
	prepareVariants,
	readDimensions,
	removeVariants,
	type Contents,
} from './images.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Assets');

/**
 * A deleted file is a folder `.deleted/<id>` on its disk with the file, its description and a note
 * about the deletion. Where the file itself is decides everything: a folder without it is a deletion
 * that did not happen or a restoration that did.
 */
const NOTE = 'deleted.yaml';
const noteSchema = z.strictObject({
	deleted: z.iso.datetime(),
	by: z.string().optional(),
	container: z.string().regex(/^[a-z0-9_-]+$/),
	folder: z
		.string()
		.refine((path) => !path.split('/').some((part) => part.startsWith('.')), 'Not a folder'),
});

/** `container` and `folder` say where the file was. */
interface DeletedAsset extends Asset {
	deletedAt: string;
	expires: string;
	/** Id of the person. */
	by: string | undefined;
}

export class AssetNotFoundError extends Error {
	override name = 'AssetNotFoundError';
}

/** Files copied by hand have one id. Only one of them can be in Deleted or in the library. */
export class IdTakenError extends Error {
	override name = 'IdTakenError';
}

export class ImpossibleEditError extends Error {
	override name = 'ImpossibleEditError';
}

/** The original of this version is not on this server. */
export class VersionGoneError extends Error {
	override name = 'VersionGoneError';
}

/** Runs in the write queue, with the file as it is now. Throws when the change must not happen. */
export type AssetGuard = (asset: Asset) => Promise<void>;

const TRASH = '.deleted';
const trashOf = (id: string) => `${TRASH}/${id}`;

export async function requireAsset(root: string, container: string, id: string): Promise<Asset> {
	const asset = (await findAssets(root, new Set([id]))).get(id);
	if (asset?.container !== container) throw new AssetNotFoundError('File not found');
	return asset;
}

/** Undefined when the folder has no file. Throws when it has one, but not all about it. */
async function readTrash(
	disk: Disk,
	{ files }: Listing,
	id: string,
): Promise<DeletedAsset | undefined> {
	const inside = [...files.keys()]
		.filter((path) => path.startsWith(`${id}/`))
		.map((path) => path.slice(id.length + 1));
	const name = inside.find((file) => !file.startsWith('.') && !file.endsWith('.yaml'));
	if (!name) return undefined;
	const read = <T>(file: string, schema: z.ZodType<T>) =>
		disk.describe(`${trashOf(id)}/${file}`, files.get(`${id}/${file}`), schema);
	const note = await read(NOTE, noteSchema);
	const description = await read(`${name}.yaml`, assetSchema);
	if (!note || !description) throw new Error(`Incomplete deleted file ${disk.handle}:${id}`);
	const { deleted, by, ...place } = note;
	return {
		...description,
		...place,
		name,
		by,
		deletedAt: deleted,
		expires: new Date(Date.parse(deleted) + KEPT_DAYS * DAY).toISOString(),
	};
}

const isOver = ({ expires }: DeletedAsset, now: number) => Date.parse(expires) <= now;

async function requireDeleted(root: string, id: string) {
	if (assetIdPattern.test(id)) {
		for (const disk of disksOf(root).values()) {
			const asset = await readTrash(disk, await disk.list(TRASH), id);
			if (asset && !isOver(asset, Date.now())) return { disk, asset };
		}
	}
	throw new AssetNotFoundError('File not found');
}

const idsIn = ({ folders }: Listing) => folders.filter((name) => assetIdPattern.test(name));

/** The last deleted first. */
export async function listDeletedAssets(root: string): Promise<DeletedAsset[]> {
	const found: DeletedAsset[] = [];
	for (const disk of disksOf(root).values()) {
		const listing = await disk.list(TRASH);
		for (const id of idsIn(listing)) {
			try {
				const asset = await readTrash(disk, listing, id);
				if (asset && !isOver(asset, Date.now())) found.push(asset);
			} catch (error) {
				// One broken file must not hide the others.
				logError(error);
			}
		}
	}
	return found.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

/** Makes a folder in Deleted ready. The answer is the path that the file has to come to. */
async function prepareTrash(disk: Disk, asset: Asset, by: string): Promise<string> {
	if (await readTrash(disk, await disk.list(TRASH), asset.id)) {
		throw new IdTakenError('Already in Deleted');
	}
	const { container, folder: place, name } = asset;
	const folder = trashOf(asset.id);
	await disk.removeAll(folder);
	const note = { deleted: new Date().toISOString(), by, container, folder: place };
	await disk.write(`${folder}/${NOTE}`, stringify(note));
	await disk.write(`${folder}/${name}.yaml`, describeAsset(asset));
	return `${folder}/${name}`;
}

export function deleteAsset(
	root: string,
	container: string,
	id: string,
	by: string,
	guard: AssetGuard,
): Promise<Asset> {
	return inWriteQueue(async () => {
		const asset = await requireAsset(root, container, id);
		await guard(asset);
		const { disk, at } = await openStore(root, container);
		const path = at(asset.folder, asset.name);
		await disk.move(path, await prepareTrash(disk, asset, by));
		// Without the file it means nothing. What stays is removed by `cleanDeletedAssets`.
		await disk.remove(`${path}.yaml`).catch(logError);
		return asset;
	});
}

/** The id is the same, so everything that refers to the file shows it again. */
export function restoreAsset(root: string, id: string): Promise<Asset> {
	return inWriteQueue(async () => {
		const { disk, asset: deleted } = await requireDeleted(root, id);
		const { deletedAt: _, expires: __, by: ___, ...asset } = deleted;
		const store = await openStore(root, asset.container);
		if ((await findAssets(root, new Set([id]))).size > 0) throw new IdTakenError('Id in use');

		const taken = new Set((await store.disk.names(store.at(asset.folder))).map(sameName));
		const restored = { ...asset, name: freeName(asset.name, taken) };
		const path = store.at(restored.folder, restored.name);
		await placeFile(disk, path, describeAsset(restored), () =>
			disk.move(`${trashOf(id)}/${asset.name}`, path),
		);
		await disk.removeAll(trashOf(id)).catch(logError);
		return restored;
	});
}

const looksOf = (contents: Contents) => [contents.hash, lookOf(contents)];

/** The file itself goes first: a removal that was cut off is not a deleted file any more. */
async function erase(root: string, disk: Disk, asset: DeletedAsset): Promise<void> {
	const { id } = asset;
	const others: Asset[] = [];
	for (const other of await listDeletedAssets(root)) if (other.id !== id) others.push(other);
	for (const container of await listContainers(root)) {
		others.push(...(await readLibrary(root, container)).assets);
	}
	const looks = new Set([asset, ...(await readVersions(disk, id)).versions].flatMap(looksOf));
	await disk.remove(`${trashOf(id)}/${asset.name}`);
	await disk.removeAll(trashOf(id));
	// A copy made by hand has the same id, and so the same versions.
	if (!others.some((other) => other.id === id)) await eraseVersions(disk, id);
	for (const look of others.flatMap(looksOf)) looks.delete(look);
	for (const look of looks) await removeVariants(root, look);
}

export function eraseAsset(root: string, id: string): Promise<void> {
	return inWriteQueue(async () => {
		const { disk, asset } = await requireDeleted(root, id);
		await erase(root, disk, asset);
	});
}

type NewContents = Pick<Asset, 'hash' | 'size' | 'width' | 'height' | 'edit' | 'font'>;

/**
 * Gives a file another look and keeps the one it had. `bring` puts a new original in its place. Runs
 * in the write queue, after the guard.
 */
async function change(
	root: string,
	asset: Asset,
	{ hash, size, width, height, edit, font }: NewContents,
	by: string,
	bring?: (disk: Disk, path: string) => Promise<void>,
): Promise<Asset> {
	const { disk, at } = await openStore(root, asset.container);
	const path = at(asset.folder, asset.name);
	const forget = await keepVersion(root, asset, bring !== undefined);
	const changed = new Date().toISOString();
	const next: Asset = {
		...asset,
		...{ hash, size, width, height, edit, font },
		changed,
		changedBy: by,
	};
	try {
		await bring?.(disk, path);
		await disk.write(`${path}.yaml`, describeAsset(next));
		return next;
	} catch (error) {
		// The description goes first: `findContents` has the kept original for it, whatever lies in
		// the place of the file. The other way round nobody would have the contents it names.
		const putBack = async () => {
			await disk.write(`${path}.yaml`, describeAsset(asset));
			if (bring) await disk.copy(`${versionsFolder(asset.id)}/${asset.hash}`, path);
			await forget();
		};
		await putBack().catch(logError);
		throw error;
	}
}

/** Puts other contents into a file. Its id, name and description stay, the crop does not. */
export async function replaceContents(
	root: string,
	container: Container,
	id: string,
	body: ReadableStream<Uint8Array> | null,
	by: string,
	guard: AssetGuard,
): Promise<Asset> {
	const { type } = await requireAsset(root, container.handle, id);
	const temporary = await storeOf(root, container).disk.temporary();
	try {
		const { hash, size } = await receive(body, temporary, container.maxSize * 1024 * 1024);
		// Another format would need another name.
		await requireType(temporary, [type]);
		const dimensions = await readDimensions(temporary, type);
		const font = isFont(type) ? await readFont(temporary) : undefined;
		const edit = dimensions && (await presetEdit(container, temporary, dimensions));
		if (isImage(type)) await prepareVariants(root, temporary, { hash, edit });

		return await inWriteQueue(async () => {
			const asset = await requireAsset(root, container.handle, id);
			await guard(asset);
			if (asset.hash === hash) throw new UploadError('same', 'The file has the same contents');
			return change(root, asset, { hash, size, ...dimensions, edit, font }, by, (disk, path) =>
				disk.put(temporary, path),
			);
		});
	} finally {
		await rm(temporary, { force: true });
	}
}

/** Undefined when the edit leaves the picture as it is. Throws when the picture has no such part. */
export function checkEdit(asset: Asset, edit: ImageEdit | undefined): ImageEdit | undefined {
	const { type, width, height } = asset;
	if (!isImage(type) || !width || !height) throw new ImpossibleEditError('This is not a picture');
	if (!edit) return undefined;
	const problem = editProblem(edit, { width, height });
	if (problem) throw new ImpossibleEditError(problem);
	return sameEdit(edit, plainEdit({ width, height })) ? undefined : edit;
}

/** Changes how the site gets the picture. Without `wanted` it is the original again. */
export async function editImage(
	root: string,
	container: string,
	id: string,
	wanted: ImageEdit | undefined,
	by: string,
	guard: AssetGuard,
): Promise<Asset> {
	const before = await requireAsset(root, container, id);
	const edit = checkEdit(before, wanted);
	const contents = { hash: before.hash, edit };
	await prepareVariants(root, await requireOriginal(root, before), contents);
	return inWriteQueue(async () => {
		const asset = await requireAsset(root, container, id);
		await guard(asset);
		// The guard knows the contents that the person saw, and this was made from others.
		if (asset.hash !== before.hash) throw new AssetNotFoundError('The file changed');
		return change(root, asset, { ...asset, edit }, by);
	});
}

/** Brings a version back. The one it replaces becomes a version too, so nothing is lost. */
export async function restoreVersion(
	root: string,
	container: string,
	id: string,
	versionId: string,
	by: string,
	guard: AssetGuard,
): Promise<Asset> {
	const before = await requireAsset(root, container, id);
	const version = (await listVersions(root, before)).versions.find((item) => item.id === versionId);
	if (!version) throw new AssetNotFoundError('Version not found');
	const kept = await findContents(root, before, version.hash);
	const local = kept && (await localOriginal(root, before, version.hash));
	if (!kept || !local) throw new VersionGoneError('The original of this version is not here');
	if (isImage(before.type)) await prepareVariants(root, local, version);
	const isOther = version.hash !== before.hash;
	return inWriteQueue(async () => {
		const asset = await requireAsset(root, container, id);
		await guard(asset);
		if (asset.hash !== before.hash) throw new AssetNotFoundError('The file changed');
		const bring = (disk: Disk, path: string) => disk.copy(kept.path, path);
		return change(root, asset, version, by, isOther ? bring : undefined);
	});
}

/** A new file with an id of its own, from the same original. Nothing uses it yet. */
export async function copyAsset(
	root: string,
	container: string,
	id: string,
	wanted: ImageEdit | undefined,
	author: string,
): Promise<Asset> {
	const before = await requireAsset(root, container, id);
	const edit = checkEdit(before, wanted);
	const contents = { hash: before.hash, edit };
	await prepareVariants(root, await requireOriginal(root, before), contents);
	return inWriteQueue(async () => {
		const asset = await requireAsset(root, container, id);
		const source = await findContents(root, asset, before.hash);
		if (asset.hash !== before.hash || !source) throw new AssetNotFoundError('The file changed');
		const { disk, at } = await openStore(root, container);
		const taken = new Set((await disk.names(at(asset.folder))).map(sameName));
		const { changed: _, changedBy: __, ...rest } = asset;
		const copy: Asset = {
			...rest,
			id: randomBytes(6).toString('hex'),
			name: freeName(asset.name, taken),
			edit,
			created: new Date().toISOString(),
			author,
		};
		const path = at(copy.folder, copy.name);
		await placeFile(disk, path, describeAsset(copy), () => disk.copy(source.path, path));
		return copy;
	});
}

/** Finishes what was cut off and removes files whose time is over. */
export function cleanDeletedAssets(root: string, now = Date.now()): Promise<void> {
	return inWriteQueue(async () => {
		for (const disk of disksOf(root).values()) {
			try {
				const listing = await disk.list(TRASH);
				for (const id of idsIn(listing)) {
					await cleanDeleted(root, disk, listing, id, now).catch(logError);
				}
			} catch (error) {
				// The next time it may answer.
				logError(error);
			}
		}
	});
}

export const registerDeletedAssetsCleanup = (cleanup: Cleanup, { root }: Project) =>
	cleanup.daily(() => cleanDeletedAssets(root));
async function cleanDeleted(root: string, disk: Disk, listing: Listing, id: string, now: number) {
	const asset = await readTrash(disk, listing, id);
	if (!asset) return disk.removeAll(trashOf(id));
	// S3 has no move: a deletion or a restoration that was cut off leaves the file in both places.
	const shown = disk.driver === 's3' && (await findAssets(root, new Set([id]))).get(id);
	if (shown && shown.hash === asset.hash && shown.container === asset.container) {
		return disk.removeAll(trashOf(id));
	}
	await dropDescription(root, asset);
	if (isOver(asset, now)) await erase(root, disk, asset);
}

/** The description that a deletion left in the library, if it was cut off after the file moved. */
async function dropDescription(root: string, asset: DeletedAsset): Promise<void> {
	const container = (await listContainers(root)).find(({ handle }) => handle === asset.container);
	if (!container) return;
	const { disk, at } = storeOf(root, container);
	const names = await disk.names(at(asset.folder));
	if (names.includes(asset.name) || !names.includes(`${asset.name}.yaml`)) return;
	const path = at(asset.folder, `${asset.name}.yaml`);
	const left = await disk.describe(path, undefined, assetSchema);
	if (left?.id === asset.id) await disk.remove(path);
}
