import { basename, extname } from 'node:path';
import { stringify } from 'yaml';
import type { z } from 'zod';
import type { Cleanup } from '../cleanup.ts';
import type { Project } from '../content/entry-types.ts';
import { AssetNotFoundError, requireAsset } from './asset-changes.ts';
import {
	freeName,
	listContainers,
	openStore,
	placeFile,
	readLibrary,
	sameName,
	storeOf,
	type Store,
} from './assets.ts';
import { assetSchema, type Asset, type Container } from './asset-schemas.ts';
import { allFields } from '../blueprints/blueprint-read.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import { openAll } from '../blueprints/fieldsets.ts';
import { hashOf, inWriteQueue, parseYaml } from '../storage/files.ts';
import { errorLog } from '../log.ts';
import { KEEP } from '../storage/files.ts';

const logError = errorLog('Assets');

const textNames = ['title', 'description', 'alt'] as const;
interface Description {
	data: z.infer<typeof assetSchema>;
	/** Hash of the file with the description. */
	version: string;
}
/** By text and locale. An empty value removes the text. */
type TextChanges = Partial<Record<(typeof textNames)[number], Record<string, string>>>;

const notePath = ({ at }: Store, { folder, name }: Pick<Asset, 'folder' | 'name'>) =>
	at(folder, `${name}.yaml`);

/** Always as it is on the disk now, also on S3. */
async function openDescription(root: string, asset: Asset): Promise<Description> {
	const store = await openStore(root, asset.container);
	const path = notePath(store, asset);
	const bytes = await store.disk.read(path);
	if (!bytes) throw new AssetNotFoundError(`No description of ${path}`);
	return { data: parseYaml(bytes, path, assetSchema), version: hashOf(bytes) };
}

export async function readDescription(
	root: string,
	container: string,
	id: string,
): Promise<Description> {
	return openDescription(root, await requireAsset(root, container, id));
}

/** `conflict` holds the description on the disk when it is not the one the person has seen. */
export function saveDescription(
	root: string,
	container: string,
	id: string,
	changes: TextChanges,
	seen: string,
): Promise<{ saved: Description } | { conflict: Description }> {
	return inWriteQueue(async () => {
		const asset = await requireAsset(root, container, id);
		const file = await openDescription(root, asset);
		if (file.version !== seen) return { conflict: file };
		const next = { ...file.data };
		for (const name of textNames) {
			const texts = Object.entries({ ...next[name], ...changes[name] }).filter(([, text]) => text);
			if (texts.length > 0) next[name] = Object.fromEntries(texts);
			else delete next[name];
		}
		const store = await openStore(root, container);
		await store.disk.write(notePath(store, asset), stringify(next));
		return { saved: await openDescription(root, asset) };
	});
}

/** Some files are in the new folder and could not be put back. Each still has its description. */
export class HalfMovedError extends Error {
	override name = 'HalfMovedError';
}

/**
 * Gives a file another path. The description is copied first, then the file moves, so wherever
 *  this breaks off, the file has its description next to it. The other copy means nothing
 * without the file and is removed here or by `cleanMovedAssets`.
 */
async function relocate(store: Store, asset: Asset, to: { folder: string; name: string }) {
	const { disk, at } = store;
	const moved = { ...asset, ...to };
	const from = notePath(store, asset);
	const bytes = await disk.read(from);
	if (!bytes) throw new AssetNotFoundError(`No description of ${from}`);
	const path = at(moved.folder, moved.name);
	await placeFile(disk, path, bytes, () => disk.move(at(asset.folder, asset.name), path));
	await disk.remove(from).catch(logError);
	return moved;
}

const takenIn = async ({ disk, at }: Store, folder: string) =>
	new Set((await disk.names(at(folder))).map(sameName));

/** `base` is the name without the extension, which stays. A taken name gets a number. */
export function renameAsset(
	root: string,
	container: string,
	id: string,
	base: string,
	was: string,
): Promise<{ asset: Asset } | { problem: 'changed' }> {
	return inWriteQueue(async () => {
		const asset = await requireAsset(root, container, id);
		const { folder, name } = asset;
		if (name !== was) return { problem: 'changed' };
		const wanted = base + extname(name);
		if (wanted === name) return { asset };
		const store = await openStore(root, container);
		const taken = await takenIn(store, folder);
		if (sameName(wanted) !== sameName(name)) {
			return { asset: await relocate(store, asset, { folder, name: freeName(wanted, taken) }) };
		}
		// Some systems see one name here, so the file goes through another one.
		const between = await relocate(store, asset, { folder, name: freeName(name, taken) });
		return { asset: await relocate(store, between, { folder, name: wanted }) };
	});
}

/** Moves all files or none. `folder` of a file is where the person saw it. */
export function moveAssets(
	root: string,
	container: Container,
	files: { id: string; folder: string }[],
	folder: string,
): Promise<{ moved: Asset[] } | { problem: 'no-folder' | 'changed' }> {
	return inWriteQueue(async () => {
		const { folders, assets } = await readLibrary(root, container);
		if (folder && !folders.includes(folder)) return { problem: 'no-folder' };
		const found: Asset[] = [];
		for (const [id, place] of new Map(files.map((file) => [file.id, file.folder]))) {
			const asset = assets.find((other) => other.id === id);
			if (asset?.folder !== place) return { problem: 'changed' };
			if (place !== folder) found.push(asset);
		}
		const store = storeOf(root, container);
		const taken = await takenIn(store, folder);
		const done: { from: Asset; to: Asset }[] = [];
		try {
			for (const from of found) {
				const name = freeName(from.name, taken);
				done.push({ from, to: await relocate(store, from, { folder, name }) });
				taken.add(sameName(name)).add(sameName(`${name}.yaml`));
			}
		} catch (error) {
			try {
				for (const { from, to } of done.reverse()) await relocate(store, to, from);
			} catch (cause) {
				throw new HalfMovedError('Some files stay in the new folder', { cause });
			}
			throw error;
		}
		return { moved: done.map(({ to }) => to) };
	});
}

type AssetsField = Extract<Field, { type: 'assets' }>;
/** Fields that take files from the container, in all blueprints and fieldsets. */
export async function fieldsFor(root: string, container: string): Promise<AssetsField[]> {
	return (await openAll(root)).flatMap(({ open }) =>
		allFields(open.blueprint.fields).filter(
			(field): field is AssetsField => field.type === 'assets' && field.container === container,
		),
	);
}
/** A field names its folder by the path, and a move would leave it with nothing. */
const isFolderInBlueprint = async (root: string, container: string, folder: string) =>
	(await fieldsFor(root, container)).some((field) =>
		`${field.folder}/`.startsWith(`${folder.normalize('NFC')}/`),
	);

export type FolderProblem = 'no-folder' | 'in-blueprint' | 'taken' | 'not-empty';

/** Everything inside comes along. */
export function renameFolder(
	root: string,
	container: Container,
	folder: string,
	name: string,
): Promise<{ folder: string } | { problem: FolderProblem }> {
	return inWriteQueue(async () => {
		if (!(await readLibrary(root, container)).folders.includes(folder)) {
			return { problem: 'no-folder' };
		}
		const { disk, at } = storeOf(root, container);
		const former = basename(folder);
		if (former === name) return { folder };
		if (await isFolderInBlueprint(root, container.handle, folder)) {
			return { problem: 'in-blueprint' };
		}
		const parent = folder.split('/').slice(0, -1).join('/');
		const others = (await disk.names(at(parent))).filter((other) => other !== former);
		if (others.some((other) => sameName(other) === sameName(name))) return { problem: 'taken' };
		await disk.moveFolder(at(folder), at(parent, name));
		return { folder: [...folder.split('/').slice(0, -1), name].join('/') };
	});
}

/** Only an empty one: also a file that the library does not show keeps the folder. */
export function deleteFolder(
	root: string,
	container: Container,
	folder: string,
): Promise<{ deleted: true } | { problem: FolderProblem }> {
	return inWriteQueue(async () => {
		if (!(await readLibrary(root, container)).folders.includes(folder)) {
			return { problem: 'no-folder' };
		}
		const { disk, at } = storeOf(root, container);
		const inside = await disk.names(at(folder));
		if (inside.some((name) => name !== KEEP)) return { problem: 'not-empty' };
		if (await isFolderInBlueprint(root, container.handle, folder)) {
			return { problem: 'in-blueprint' };
		}
		await disk.removeEmptyFolder(at(folder));
		return { deleted: true };
	});
}

/**
 * Finishes moves that were cut off: removes the second copy of a description, and on S3 also the
 * second copy of the file.
 */
export function cleanMovedAssets(root: string): Promise<void> {
	return inWriteQueue(async () => {
		for (const container of await listContainers(root)) {
			await cleanMoved(root, container).catch(logError);
		}
	});
}

export const registerMovedAssetsCleanup = (cleanup: Cleanup, { root }: Project) =>
	cleanup.daily(() => cleanMovedAssets(root));
async function cleanMoved(root: string, container: Container): Promise<void> {
	const { disk, at } = storeOf(root, container);
	const known = new Map<string, Asset>();
	for (const asset of (await readLibrary(root, container)).assets) {
		const first = known.get(asset.id);
		if (!first) known.set(asset.id, asset);
		else if (disk.driver === 's3' && isTwin(first, asset)) {
			await disk.remove(at(asset.folder, asset.name));
			await disk.remove(at(asset.folder, `${asset.name}.yaml`));
		}
	}
	const { files } = await disk.list(at(''));
	for (const [path, stamp] of files) {
		if (!path.endsWith('.yaml') || files.has(path.slice(0, -'.yaml'.length))) continue;
		if (path.split('/').some((part) => part.startsWith('.'))) continue;
		const left = await disk.describe(at(path), stamp, assetSchema).catch(() => undefined);
		if (left && known.has(left.id)) await disk.remove(at(path));
	}
}
/** Descriptions with the same words, not only the same id: these are two halves of one move. */
const isTwin = (a: Asset, b: Asset) =>
	JSON.stringify({ ...a, folder: '', name: '' }) === JSON.stringify({ ...b, folder: '', name: '' });
