import { randomUUID } from 'node:crypto';
import { access, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import { DAY, KEPT_DAYS, KeyTakenError } from './deleted.ts';
import { listFiles, readYaml, writeFileAtomic } from '../storage/files.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Deleted');

/**
 * A taxonomy, a global set, a menu, a template, a shared section or a form is one folder,
 * `<area>/<handle>`. A deleted one is the same folder in `<area>/.deleted` with a note about the
 * deletion. The move is one step. All changes here run inside the write queue, and handles are
 * checked by the caller.
 */
export type Area = 'taxonomies' | 'globals' | 'navigation' | 'templates' | 'sections' | 'forms';

const NOTE = 'deleted.yaml';
export const noteSchema = z.strictObject({
	deleted: z.iso.datetime(),
	by: z.string().optional(),
});

export interface Deleted {
	/** Id of the person. */
	by: string | undefined;
	deletedAt: string;
	expires: string;
}

export const trashOf = (root: string, area: Area) => join(root, area, '.deleted');
export const deletedFolder = (root: string, area: Area, handle: string) =>
	join(trashOf(root, area), handle);

export const exists = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);

const expiresAt = (deleted: string) =>
	new Date(Date.parse(deleted) + KEPT_DAYS * DAY).toISOString();
export const isOver = (deleted: string, now: number) => Date.parse(expiresAt(deleted)) <= now;
export const describeNote = ({ deleted, by }: z.infer<typeof noteSchema>): Deleted => ({
	by,
	deletedAt: deleted,
	expires: expiresAt(deleted),
});

/** Undefined when nothing was deleted under this name, or its time is over. */
export async function readDeletedFolder(
	root: string,
	area: Area,
	handle: string,
): Promise<Deleted | undefined> {
	const note = await readYaml(join(deletedFolder(root, area, handle), NOTE), noteSchema);
	return note && !isOver(note.data.deleted, Date.now()) ? describeNote(note.data) : undefined;
}

/** The last deleted first. One broken file must not hide the others. */
export async function listDeleted<T extends Deleted>(
	names: string[],
	read: (name: string) => Promise<T | undefined>,
): Promise<T[]> {
	const found: T[] = [];
	for (const name of names) {
		const item = await read(name).catch(logError);
		if (item) found.push(item);
	}
	return found.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

export async function deleteFolder(
	root: string,
	area: Area,
	handle: string,
	by: string,
): Promise<void> {
	const target = deletedFolder(root, area, handle);
	if (await exists(target)) throw new KeyTakenError('Already in Deleted');
	const folder = join(root, area, handle);
	// Without the move the note means nothing.
	await writeFileAtomic(join(folder, NOTE), stringify({ deleted: new Date().toISOString(), by }));
	try {
		await mkdir(trashOf(root, area), { recursive: true });
		await rename(folder, target);
	} catch (error) {
		await rm(join(folder, NOTE), { force: true }).catch(logError);
		throw error;
	}
}

/** The caller has checked that nothing took the place. */
export async function restoreFolder(root: string, area: Area, handle: string): Promise<void> {
	const folder = join(root, area, handle);
	await rename(deletedFolder(root, area, handle), folder);
	await rm(join(folder, NOTE)).catch(logError);
}

/** One step, so a removal that was cut off does not leave half of the folder. */
export async function eraseFolder(root: string, area: Area, handle: string): Promise<void> {
	const doomed = join(trashOf(root, area), `.${handle}.${randomUUID()}.tmp`);
	await rename(deletedFolder(root, area, handle), doomed);
	await rm(doomed, { recursive: true });
}

/** Finishes what was cut off and removes what is over. A note that cannot be read is left alone. */
export async function cleanFolders(root: string, area: Area, now: number): Promise<void> {
	for (const name of await listFiles(trashOf(root, area))) {
		try {
			if (/^\..*\.tmp$/.test(name)) {
				await rm(join(trashOf(root, area), name), { recursive: true });
			}
			if (!/^[a-z0-9_-]+$/.test(name)) continue;
			const note = await readYaml(join(deletedFolder(root, area, name), NOTE), noteSchema);
			if (note && isOver(note.data.deleted, now)) await eraseFolder(root, area, name);
		} catch (error) {
			logError(error);
		}
	}
}
