import { appendFile, mkdir, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import { entryId } from '../../relations.ts';
import type { EntryRef } from '../content/entry-types.ts';
import {
	inWriteQueue,
	isMissing,
	listFiles,
	logBrokenFile,
	readYamlCached,
	writeFileAtomic,
} from '../storage/files.ts';

/**
 * What an import created, in `imports/<id>.yaml`. It is in Git with the content, so it has no
 * values of the source in it, only hashes: a value can be personal.
 */
const itemSchema = z.union([
	/**
	 * `row` is the hash of what the source calls the entry. `version` is of the created draft: with
	 * another one somebody has edited it since. A later line about the same entry replaces it.
	 * `entry` is `blog/first`. `held`: the old site did not show it, so it is never published with
	 * the others.
	 */
	z.strictObject({
		row: z.string(),
		entry: z.string(),
		version: z.string().optional(),
		held: z.enum(['draft', 'closed']).optional(),
		/** Hashes of its addresses on the old site, so that links of other texts can find it. */
		addresses: z.array(z.string()).optional(),
	}),
	/** `file` is the hash of where it came from. `new`: the library did not have it before. */
	z.strictObject({ file: z.string(), asset: z.string(), new: z.literal(true).optional() }),
	z.strictObject({ redirect: z.string() }),
	/** One that the import created, such as `topics/news`, and its version then. */
	z.strictObject({ term: z.string(), version: z.string().optional() }),
	/** Handles of what the import made for its entries. The line is there before the thing. */
	z.strictObject({ collection: z.string() }),
	z.strictObject({ taxonomy: z.string() }),
	/** A menu that the import made, and its version as the import left it. */
	z.strictObject({ menu: z.string(), version: z.string().optional() }),
]);
export type JournalItem = z.infer<typeof itemSchema>;
export type JournalEntry = Extract<JournalItem, { entry: string }>;

const headSchema = z.strictObject({
	source: z.enum(['csv', 'wordpress']),
	locale: z.string(),
	/** Id of the person. */
	by: z.string(),
	started: z.string(),
	/** Until then nobody can publish the drafts of the import. */
	finished: z.string().optional(),
});
type JournalHead = z.infer<typeof headSchema>;
const journalSchema = headSchema.extend({
	items: z
		.array(itemSchema)
		.nullable()
		.transform((items) => items ?? []),
});
export type Journal = z.infer<typeof journalSchema>;

const folder = (root: string) => join(root, 'imports');
const pathOf = (root: string, id: string) => join(folder(root), `${id}.yaml`);
const journalName = /^([\w-]+)\.yaml$/;

/** One that cannot be read is left out: it must not stop the work with the rest of the content. */
export async function readJournals(root: string): Promise<(Journal & { id: string })[]> {
	const found: (Journal & { id: string })[] = [];
	for (const name of await listFiles(folder(root))) {
		const id = journalName.exec(name)?.[1];
		if (!id) continue;
		try {
			const file = await readYamlCached(pathOf(root, id), journalSchema);
			if (file) found.push({ ...file.data, id });
		} catch (error) {
			logBrokenFile(error);
		}
	}
	return found;
}

export const isBeingImported = async (root: string, { collection, key, locale }: EntryRef) =>
	(await readJournals(root)).some(
		(journal) =>
			!journal.finished &&
			journal.locale === locale &&
			journal.items.some((item) => 'entry' in item && item.entry === entryId(collection, key)),
	);

/**
 * For an entry that goes back to a draft with the same values: without the version in the journal
 * it counts as one that people have dealt with. Runs inside the write queue.
 */
export async function forgetVersion(root: string, { collection, key, locale }: EntryRef) {
	for (const journal of await readJournals(root)) {
		if (journal.locale !== locale) continue;
		const entry = entryId(collection, key);
		const line = journal.items.findLast((item) => 'entry' in item && item.entry === entry);
		if (!line || !('entry' in line) || line.version === undefined) continue;
		const { version: _, ...rest } = line;
		await addToJournal(root, journal.id, [rest]);
	}
}

const lineOf = (item: object) => `  - ${JSON.stringify(item)}\n`;

/**
 * Removes what a stop of the server left half done. `exists` tells whether an entry is really there:
 * its line is written first, so the last one can be ahead of the content.
 */
export function repairJournal(
	root: string,
	id: string,
	exists: (entry: string) => Promise<boolean>,
): Promise<void> {
	return inWriteQueue(async () => {
		const path = pathOf(root, id);
		let text: string;
		try {
			text = await readFile(path, 'utf8');
		} catch (error) {
			if (isMissing(error)) return;
			throw error;
		}
		const whole = text.slice(0, text.lastIndexOf('\n') + 1);
		if (whole !== text) await writeFileAtomic(path, whole);
		const last = (await readYamlCached(path, journalSchema))?.data.items.at(-1);
		if (!last || !('entry' in last) || (await exists(last.entry))) return;
		await writeFileAtomic(path, whole.slice(0, whole.lastIndexOf('\n', whole.length - 2) + 1));
	});
}

/** Starts the journal, or goes on with the one that is there. */
export function openJournal(root: string, id: string, head: JournalHead): Promise<Journal> {
	return inWriteQueue(async () => {
		const path = pathOf(root, id);
		const file = await readYamlCached(path, journalSchema);
		if (file) return file.data;
		await mkdir(folder(root), { recursive: true });
		await writeFileAtomic(path, `${stringify(head)}items:\n`);
		return { ...head, items: [] };
	});
}

/** Appended, not written anew: a long import would copy the whole file for each entry. */
export async function addToJournal(root: string, id: string, items: readonly JournalItem[]) {
	if (items.length > 0) await appendFile(pathOf(root, id), items.map(lineOf).join(''));
}

/**
 * Puts the thing into the journal and creates it. Neither stays without the other. `create` returns
 * the version of the draft when it is an entry.
 */
export async function withJournal(
	root: string,
	id: string,
	item: Omit<JournalEntry, 'version'> | { collection: string } | { taxonomy: string },
	create: () => Promise<string | void>,
): Promise<void> {
	const file = await open(pathOf(root, id), 'r+');
	try {
		const { size } = await file.stat();
		await file.write(lineOf(item), size);
		try {
			const version = await create();
			// Over the line, in one step: it is never missing.
			if (version) await file.write(lineOf({ ...item, version }), size);
		} catch (error) {
			await file.truncate(size);
			throw error;
		}
	} finally {
		await file.close();
	}
}

/** Opens its drafts for publishing. Nothing happens to an import that has not begun or is over. */
export const closeJournal = (root: string, id: string, now = new Date()): Promise<void> =>
	inWriteQueue(async () => {
		const path = pathOf(root, id);
		const file = await readYamlCached(path, journalSchema);
		if (!file || file.data.finished) return;
		const text = await readFile(path, 'utf8');
		await writeFileAtomic(path, text.replace(/^items:/m, `finished: ${now.toISOString()}\nitems:`));
	});
