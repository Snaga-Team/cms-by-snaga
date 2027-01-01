import { setImmediate } from 'node:timers/promises';
import { entryId } from '../../relations.ts';
import { slugify } from '../../slug.ts';
import type { Blueprint } from '../blueprints/blueprint-schema.ts';
import { checkFields, defaultsOf } from '../blueprints/field-checks.ts';
import { listShownEntries } from '../content/entry-files.ts';
import type { EntryData } from '../content/entry-types.ts';
import { findMentioned } from '../content/mentioned.ts';
import type { Collection } from '../storage/collections.ts';
import { hashOf } from '../storage/files.ts';
import { idOf, type Term } from '../taxonomies/taxonomies.ts';
import type { CellProblem } from './cells.ts';
import type { ImportCounts, ImportProblem } from './import-types.ts';
import { readJournals, type JournalEntry } from './journal.ts';
import type { Target } from './template.ts';
import { isText } from './to-rich-text.ts';

/** One future entry, whatever it was read from. */
export interface Candidate {
	/** What the person finds it by: a row of a table, a number in another source. */
	row: number;
	data: Record<string, unknown>;
	/** Found while it was read. */
	problems: (CellProblem & { column: string })[];
	/** Addresses of files to bring, by handle of the field. */
	downloads: Record<string, string[]>;
	/** Alternative texts that the source has for these files, by address. */
	alts?: Record<string, string> | undefined;
	oldUrl?: string | undefined;
	/** Hashes of the addresses of the old site that other texts may link to: the entry is public there. */
	addresses?: string[];
	/** Names it in every import, when the source has something steadier than the address. */
	source?: string;
	/** It was not open on the old site. */
	held?: 'draft' | 'closed' | undefined;
	/** Source of the page above it, when it has one. */
	parent?: string | undefined;
	/** Its page on the old site. Only for a preview, and never kept. */
	link?: string | undefined;
	/** What the source says in each field, as a short text. Only for a preview. */
	from?: Record<string, string> | undefined;
	/** How the source calls what it fills each field from. Only for a preview. */
	names?: Record<string, string> | undefined;
}
export interface ReadyRow extends Candidate {
	/** Names the entry in the journal of the import. The same in each file that has it. */
	source: string;
}
export interface Checked {
	counts: ImportCounts;
	problems: ImportProblem[];
	/**
	 * Those that can be imported, with the address that they get. Also those that this import has
	 * already created.
	 */
	ready: ReadyRow[];
	/** Changes with the fields of the collection. */
	schema: string;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** What the site already has: addresses, or titles in a collection without pages. */
async function namesTaken(
	{ project, collection, locale, blueprint }: Target,
	own: ReadonlySet<string>,
) {
	const handle = blueprint.fields.some((field) => field.handle === 'slug') ? 'slug' : 'title';
	const taken = new Set<string>();
	for (const entry of await listShownEntries(project.root, collection.handle)) {
		if (entry.locale !== locale) continue;
		// Titles can repeat inside one file, and this import has promised them all.
		if (handle === 'title' && own.has(entry.key)) continue;
		for (const version of [entry.draft, entry.live]) {
			const name = textOf(version?.data[handle as keyof EntryData]);
			if (name) taken.add(name.toLowerCase());
		}
	}
	return { handle, taken };
}

/** What imports have already made in this language. */
async function readImported({ project, collection, locale }: Target, id: string | undefined) {
	const own = new Map<string, string>();
	/** Entries by their name in the source. A deleted one can have come again. */
	const here = new Map<string, Set<string>>();
	const anywhere = new Map<string, Set<string>>();
	const isHere = (entry: string) => entry.startsWith(entryId(collection.handle, ''));
	const add = (list: Map<string, Set<string>>, { row, entry }: JournalEntry) =>
		list.set(row, (list.get(row) ?? new Set()).add(entry));
	for (const journal of await readJournals(project.root)) {
		if (journal.locale !== locale) continue;
		for (const item of journal.items) {
			if (!('entry' in item)) continue;
			if (journal.id !== id) {
				add(anywhere, item);
				if (isHere(item.entry)) add(here, item);
			} else if (isHere(item.entry)) own.set(item.row, item.entry);
		}
	}
	/** Whether an entry is still there, also in another collection. */
	const existing = new Map<string, ReadonlySet<string>>();
	const exists = async (entry: string) => {
		const [handle, key] = entry.split('/') as [string, string];
		if (!existing.has(handle)) {
			const shown = await listShownEntries(project.root, handle);
			existing.set(
				handle,
				new Set(shown.filter((one) => one.locale === locale).map((one) => one.key)),
			);
		}
		return existing.get(handle)!.has(key);
	};
	return {
		own,
		/** `isSteady`: the name is good for all collections. */
		async isImported(source: string, isSteady: boolean): Promise<boolean> {
			for (const entry of (isSteady ? anywhere : here).get(source) ?? []) {
				if (await exists(entry)) return true;
			}
			return false;
		},
	};
}

type Said = [message: string, fix?: string];
/** What stands in the way of an entry, in the words of its source. */
interface Words {
	imported: Said;
	addressTaken: (address: string) => Said;
	titleTaken: Said;
	/** `row` is the one before with the same. */
	sameAddress: (row: number, address: string) => Said;
	sameTitle: (row: number) => Said;
	sameOldUrl: (row: number) => Said;
}
const tableWords: Words = {
	imported: [
		'This row was imported before, so it is skipped',
		'Delete the row, or delete the entry to import it again.',
	],
	addressTaken: (address) => [
		`An entry with the address “${address}” already exists, so the row is skipped`,
		'Delete the row, or change it to import a second entry.',
	],
	titleTaken: [
		'An entry with this title already exists, so the row is skipped',
		'Delete the row, or change it to import a second entry.',
	],
	sameAddress: (row, address) => [
		`Row ${row} has the same address “${address}”`,
		'Write another slug.',
	],
	sameTitle: (row) => [`Row ${row} has the same title`],
	sameOldUrl: (row) => [`Row ${row} has the same old address`, 'Keep it in one row.'],
};
/** Without values, so that the same problem of many entries is one line. */
export const siteWords: Words = {
	imported: ['Was imported before', 'To import it again, delete the entry here first.'],
	addressTaken: () => [
		'An entry with this address already exists',
		'Change the slug of one of them, here or in WordPress.',
	],
	titleTaken: ['An entry with this title already exists', 'Rename one of them, or leave it out.'],
	sameAddress: () => [
		'Another entry of this import has the same address',
		'Leave one of them out, or change its slug in WordPress.',
	],
	sameTitle: () => ['Another entry of this import has the same title'],
	sameOldUrl: () => [
		'Another entry of this import has the same old address',
		'Leave one of them out.',
	],
};

interface Options {
	/** The import that goes on. Its entries are not in its own way. */
	importId?: string | undefined;
	words?: Words;
	/** Terms that the import creates before the entries. */
	newTerms?: Iterable<Pick<Term, 'taxonomy' | 'key'>>;
	/** Also say what is missing in fields that the source has nothing for. */
	allFields?: boolean;
}

/** Another blueprint or another address of the entries needs another check. */
export const schemaOf = ({ route }: Collection, blueprint: Blueprint) =>
	hashOf(JSON.stringify([route, blueprint]));

/**
 * Says about each candidate whether it can become a draft. Writes nothing. A draft may be
 * incomplete, so what stops only publishing is a warning.
 */
export async function checkCandidates(
	target: Target,
	candidates: readonly Candidate[],
	userId: string,
	{ importId, words = tableWords, newTerms = [], allFields = false }: Options = {},
): Promise<Checked> {
	const { project, blueprint, locale, fields } = target;
	const texts = new Set(
		blueprint.fields.filter(({ type }) => isText(type)).map(({ handle }) => handle),
	);
	const columns = new Set((allFields ? blueprint.fields : fields).map(({ handle }) => handle));
	const { own: created, isImported } = await readImported(target, importId);
	const { handle: nameField, taken } = await namesTaken(
		target,
		new Set([...created.values()].map((entry) => entry.split('/')[1]!)),
	);
	const { files, terms: there } = await findMentioned(
		project.root,
		candidates.map(({ data }) => data),
	);
	const sources = new Set(candidates.map(({ source }) => source));
	const terms = new Map(there);
	for (const one of newTerms) {
		terms.set(idOf(one), { ...one, data: {}, version: '', modified: 0 });
	}
	const mentioned = { files, terms };
	const defaults = defaultsOf(blueprint, { user: userId, locale });
	/** First row with the name. */
	const seen = new Map<string, number>();
	const seenOld = new Map<string, number>();
	const problems: ImportProblem[] = [];
	const ready: ReadyRow[] = [];
	const repeats = new Map<string, number>();
	const counts = { rows: candidates.length, ready: 0, errors: 0, skipped: 0, warnings: 0 };

	for (const [index, candidate] of candidates.entries()) {
		// A long file must not stop the site for everybody else.
		if (index % 25 === 24) await setImmediate();
		const { row } = candidate;
		const own: ImportProblem[] = [];
		const about =
			candidate.source === undefined ? { row } : { row, title: textOf(candidate.data.title) };
		for (const problem of candidate.problems) own.push({ ...about, ...problem });
		const say = (column: string, level: ImportProblem['level'], message: string, fix?: string) =>
			own.push({ ...about, column, level, message, fix });
		const data = { ...candidate.data };

		const title = textOf(data.title);
		if (!title && !own.some(({ column }) => column === 'title')) {
			say('title', 'error', 'The title is empty', 'Every entry needs a title.');
		}
		if (nameField === 'slug') {
			const slug = textOf(data.slug);
			const proper = slugify(slug || title);
			if (slug && slug !== proper) {
				const fix = proper ? `Write ${proper}.` : 'Use letters, digits and hyphens.';
				say('slug', 'error', 'The slug has characters that an address cannot have', fix);
			} else if (title && !proper) {
				say('slug', 'error', 'No address can be made from the title', 'Fill in the slug.');
			}
			data.slug = proper;
		}
		// A parent can have come with an import before. Otherwise the page goes to the top level.
		let parent = candidate.parent;
		const isKnown = (one: string) =>
			sources.has(one) || created.has(one) ? true : isImported(one, false);
		if (parent !== undefined && !(await isKnown(parent))) {
			say(
				'',
				'warning',
				'The parent page is not in this import or on the site, so the page goes to the top level',
				'Import the parent page too, or move this page in Pages.',
			);
			parent = undefined;
		}
		const name = textOf(data[nameField]).toLowerCase();
		const repeat = repeats.get(name) ?? 0;
		repeats.set(name, repeat + 1);
		const source = candidate.source ?? hashOf(`${name}\n${repeat}`).slice(0, 16);
		if (created.has(source)) {
			counts.ready++;
			ready.push({ ...candidate, data, source, parent });
			seen.set(name, row);
			if (candidate.oldUrl !== undefined) seenOld.set(candidate.oldUrl, row);
			continue;
		}
		if (name && (await isImported(source, candidate.source !== undefined))) {
			say(nameField, 'skipped', ...words.imported);
		} else if (name && taken.has(name)) {
			const said = nameField === 'slug' ? words.addressTaken(name) : words.titleTaken;
			say(nameField, 'skipped', ...said);
		} else if (name) {
			const before = seen.get(name);
			if (before === undefined) seen.set(name, row);
			else if (nameField === 'slug') {
				say('slug', 'error', ...words.sameAddress(before, name));
			} else say('title', 'warning', ...words.sameTitle(before));
		}
		const { oldUrl } = candidate;
		if (oldUrl !== undefined) {
			const before = seenOld.get(oldUrl);
			if (before === undefined) seenOld.set(oldUrl, row);
			else say('old_url', 'error', ...words.sameOldUrl(before));
		}

		const failed = new Set(
			own.filter(({ level }) => level === 'error').map(({ column }) => column),
		);
		// It would come from the title, and that is named already.
		if (!title) failed.add('slug');
		const full = { ...defaults, ...data };
		for (const { handle, message } of checkFields(blueprint, full, 'draft')) {
			const column = handle.split('.')[0]!;
			if (failed.has(column)) continue;
			failed.add(column);
			say(column, 'error', message);
		}
		for (const { handle, message } of checkFields(blueprint, full, 'publish', mentioned)) {
			// A field without a column is named once, next to the template.
			if (failed.has(handle) || !columns.has(handle)) continue;
			// A field for files is not filled yet. A text is there whether its pictures come or not.
			if (candidate.downloads[handle] && !texts.has(handle)) continue;
			say(handle, 'warning', message, 'The draft is created, but cannot be published like this.');
		}

		problems.push(...own);
		const has = (level: ImportProblem['level']) => own.some((problem) => problem.level === level);
		if (has('error')) counts.errors++;
		else if (has('skipped')) counts.skipped++;
		else {
			counts.ready++;
			if (has('warning')) counts.warnings++;
			ready.push({ ...candidate, data, source, parent });
		}
	}
	return { counts, problems, ready, schema: schemaOf(target.collection, blueprint) };
}
