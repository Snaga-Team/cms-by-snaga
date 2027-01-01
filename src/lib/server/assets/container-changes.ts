import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import { z } from 'zod';
import { assetTypeNames } from '../../asset-types.ts';
import { listDeletedAssets } from './asset-changes.ts';
import { fieldsFor } from './asset-details.ts';
import { ContainerGoneError, containerOf, listContainers, storeOf } from './assets.ts';
import { containerSchema, rootSchema, type Container } from './asset-schemas.ts';
import { disksOf, SITE_DISK, type Disk } from './disks.ts';
import { invalid } from '../content/entry-errors.ts';
import { inWriteQueue, readYaml, writeFileAtomic } from '../storage/files.ts';
import { DiskError } from './s3.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Assets');

/** `BODY_SIZE_LIMIT` of the server, see the Dockerfile. */
const LARGEST = 100;
/** Parts of addresses of the API. */
const KEPT = ['deleted', 'previews', 'constructor'];

const limits = {
	title: z
		.string()
		.trim()
		.min(1, 'Name is required')
		.max(100, 'Use up to 100 characters')
		.regex(/^[^\p{Cc}]*$/u, 'Use one line'),
	types: z.array(z.enum(assetTypeNames)).min(1, 'Choose at least one type'),
	maxSize: z
		.number('Enter a number of megabytes')
		.positive('Enter a number above 0')
		.max(LARGEST, `The server takes up to ${LARGEST} MB`),
	format: z.enum(['webp', 'avif']),
};
const place = {
	handle: z
		.string()
		.trim()
		.min(1, 'Handle is required')
		.max(60, 'Handle is too long')
		.regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _, starting with a letter'),
	disk: z.string(),
	root: rootSchema,
};
export const newContainerSchema = z.strictObject({ ...limits, ...place });
export const editContainerSchema = z.strictObject({
	...limits,
	/** The handle can be one from a file made by hand, so it is only checked when it changes. */
	handle: z.string(),
	disk: place.disk,
	root: place.root,
	seen: z.string(),
});
type NewContainer = z.infer<typeof newContainerSchema>;

export class ContainerChangedError extends Error {
	override name = 'ContainerChangedError';
}

export interface ContainerSettings {
	container: Container;
	/** Why the disk, the root and the handle stay. */
	locked: { place: string | undefined; handle: string | undefined };
	seen: string;
}

const pathOf = (root: string, handle: string) => join(root, 'assets', `${handle}.yaml`);

/** Other disks can be folders of this one, so whole addresses are compared. */
const addressOf = (disk: Disk, folder: string) =>
	`${disk.location}/${folder}/`.normalize('NFC').toLowerCase();

function requireFreeRoot(
	root: string,
	containers: readonly Container[],
	self: string | undefined,
	disk: Disk,
	folder: string,
): void {
	const wanted = addressOf(disk, folder);
	for (const other of containers) {
		const otherDisk = disksOf(root).get(other.disk);
		if (other.handle === self || !otherDisk) continue;
		const taken = addressOf(otherDisk, other.root);
		if (wanted.startsWith(taken) || taken.startsWith(wanted)) {
			const message = `Folder already in use. Choose one outside the container “${other.title}”.`;
			throw invalid('root', message);
		}
	}
}

/** A disk that cannot keep files is better known now than at the first upload. */
async function requireWorking(disk: Disk, folder: string): Promise<void> {
	const path = `${folder}/.check-${randomUUID()}`;
	try {
		await disk.write(path, 'ok');
		const read = await disk.read(path);
		await disk.remove(path);
		if (read?.toString() !== 'ok') throw new DiskError(`“${disk.title}” does not keep files`);
	} catch (error) {
		logError(error);
		throw invalid(
			'disk',
			error instanceof DiskError ? `${error.message}.` : `“${disk.title}” cannot be written to.`,
		);
	}
}

function requireDisk(root: string, handle: string): Disk {
	const disk = disksOf(root).get(handle);
	if (!disk) throw invalid('disk', 'Choose a disk');
	return disk;
}
function requireFreeHandle(containers: readonly Container[], handle: string): void {
	if (KEPT.includes(handle)) {
		throw invalid('handle', `“${handle}” is kept by the CMS. Use another handle.`);
	}
	if (containers.some((other) => other.handle === handle)) {
		throw invalid('handle', 'Another container has this handle');
	}
}

/** Only what differs from a container without these settings. */
const placeIn = ({ handle, disk, root }: Pick<Container, 'handle' | 'disk' | 'root'>) => ({
	disk: disk === SITE_DISK ? undefined : disk,
	root: root === handle ? undefined : root,
});

export function createContainer(root: string, wanted: NewContainer): Promise<void> {
	return inWriteQueue(async () => {
		const containers = await listContainers(root);
		const { title, handle, types, maxSize, format } = wanted;
		requireFreeHandle(containers, handle);
		// Files in Deleted would come back into this one.
		if ((await listDeletedAssets(root)).some(({ container }) => container === handle)) {
			throw invalid('handle', 'Deleted files belong to a container with this handle');
		}
		const disk = requireDisk(root, wanted.disk);
		requireFreeRoot(root, containers, undefined, disk, wanted.root);
		await requireWorking(disk, wanted.root);
		const file = { title, types, maxSize, ...placeIn(wanted) };
		const text = stringify({ ...file, ...(format === 'avif' && { format }) });
		await writeFileAtomic(pathOf(root, handle), text);
	});
}

async function findLocks(root: string, container: Container): Promise<ContainerSettings['locked']> {
	let place: string | undefined;
	try {
		const { disk, at } = storeOf(root, container);
		const { files, folders } = await disk.list(at(''));
		const isFilled = [...files.keys(), ...folders].some((path) => !path.startsWith('.'));
		if (isFilled) place = 'The storage location is locked while this container holds files.';
		else if ((await listDeletedAssets(root)).some((one) => one.container === container.handle)) {
			place = 'The storage location is locked while its files are in Deleted.';
		}
	} catch (error) {
		// Nobody knows what is in there. The limits can still change.
		if (!(error instanceof DiskError)) throw error;
		place = `The storage location is locked. ${error.message}.`;
	}
	const isNamed = (await fieldsFor(root, container.handle)).length > 0;
	return { place, handle: place ?? (isNamed ? 'Fields in blueprints refer to it.' : undefined) };
}

export async function readContainer(root: string, handle: string): Promise<ContainerSettings> {
	const isKnown = (await listContainers(root)).some((one) => one.handle === handle);
	const file = isKnown && (await readYaml(pathOf(root, handle), containerSchema));
	if (!file) throw new ContainerGoneError('The container no longer exists');
	const container = containerOf(handle, file.data);
	return { container, locked: await findLocks(root, container), seen: file.version };
}

/** The limits are for new uploads: files that are there stay as they are. */
export function saveContainer(
	root: string,
	was: string,
	{ seen, ...wanted }: z.infer<typeof editContainerSchema>,
): Promise<void> {
	return inWriteQueue(async () => {
		const { container, locked, seen: version } = await readContainer(root, was);
		if (version !== seen) throw new ContainerChangedError('The container changed');
		const isRenamed = wanted.handle !== was;
		const isMoved = wanted.disk !== container.disk || wanted.root !== container.root;
		const containers = await listContainers(root);
		if (isRenamed) {
			if (locked.handle) throw invalid('handle', locked.handle);
			const handle = place.handle.safeParse(wanted.handle);
			if (!handle.success) throw invalid('handle', handle.error.issues[0]!.message);
			requireFreeHandle(containers, handle.data);
		}
		if (isMoved) {
			if (locked.place) throw invalid('root', locked.place);
			const disk = requireDisk(root, wanted.disk);
			requireFreeRoot(root, containers, was, disk, wanted.root);
			await requireWorking(disk, wanted.root);
		}
		const path = pathOf(root, was);
		// Comments stay.
		const document = parseDocument(await readFile(path, 'utf8'));
		const set = (name: string, value: unknown) =>
			value === undefined ? document.delete(name) : document.set(name, value);
		if (wanted.title !== container.title) set('title', wanted.title);
		if ([...wanted.types].sort().join() !== [...container.types].sort().join()) {
			set('types', document.createNode(wanted.types, { flow: true }));
		}
		if (wanted.maxSize !== container.maxSize) set('maxSize', wanted.maxSize);
		if (wanted.format !== (container.format ?? 'webp')) {
			set('format', wanted.format === 'avif' ? 'avif' : undefined);
		}
		if (isRenamed || isMoved) {
			for (const [name, value] of Object.entries(placeIn(wanted))) set(name, value);
		}
		const text = document.toString({ lineWidth: 0 });
		if (!isRenamed) return writeFileAtomic(path, text);
		await writeFileAtomic(pathOf(root, wanted.handle), text);
		await rm(path);
	});
}
