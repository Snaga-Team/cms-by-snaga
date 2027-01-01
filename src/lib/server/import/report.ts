import { isCutOffMessage } from '../content/addresses.ts';
import { entryId } from '../../relations.ts';
import type { Collection } from '../storage/collections.ts';
import { readAddresses } from '../content/addresses.ts';
import { takenError } from '../content/content-errors.ts';
import { loadEntries, titleOf } from '../content/entry-files.ts';
import type { Entry, EntryRef, Project } from '../content/entry-types.ts';
import { liveSiteOfDrafts } from '../content/live-site.ts';
import { checkValues, STUB_LEFT } from '../content/publishing.ts';
import type { People } from '../content/review-api.ts';
import type {
	ImportFailure,
	ImportIssue,
	ImportProblem,
	ImportReport,
	ReportGroup,
	ReportIssue,
	ReportRow,
	ReportState,
} from './import-types.ts';
import type { StoredImport, StoredRun } from './imports.ts';
import { readJournals, type JournalEntry, type JournalItem } from './journal.ts';

export interface ReportContext {
	project: Project;
	auth: Pick<People, 'reviews'>;
	/** All that the import fills. */
	collections: Collection[];
	stored: Pick<StoredImport, 'id' | 'locale' | 'counts'>;
	run: StoredRun;
}
/** An entry of the import that is still there. */
export interface Imported extends ReportRow {
	ref: EntryRef;
	content: Entry;
	/** Nobody has changed the draft since the import. */
	isUntouched: boolean;
}

const OLD_URL = 'old_url';
const isBlocking = ({ column }: Pick<ReportIssue, 'column'>) => column !== OLD_URL;
export const isMissingFile = (failure: ImportFailure) =>
	failure.url !== undefined && failure.entry !== undefined;

export const journalOf = async (root: string, id: string): Promise<readonly JournalItem[]> =>
	(await readJournals(root)).find((journal) => journal.id === id)?.items ?? [];

/** Each draft as the import left it, by the id of the entry. */
export const draftsIn = (items: readonly JournalItem[]): Map<string, JournalEntry> =>
	new Map(items.flatMap((item) => ('entry' in item ? [[item.entry, item] as const] : [])));
export function refOf(entry: string, locale: string): EntryRef {
	const [collection, key] = entry.split('/') as [string, string];
	return { collection, key, locale };
}

const issueOf = ({ column, message, url }: ImportFailure): ReportIssue => {
	const issue = { column, message, ...(url !== undefined && { url }) };
	return { ...issue, id: `${column}:${message}` };
};

interface Place {
	addresses: Awaited<ReturnType<typeof readAddresses>>;
	siteOf: Awaited<ReturnType<typeof liveSiteOfDrafts>>;
}

/** What became of the entries, read from the content each time: people go on working with them. */
export async function readImported(
	{ project, auth, collections, stored, run }: ReportContext,
	items: readonly JournalItem[],
): Promise<Imported[]> {
	const { root } = project;
	const { locale } = stored;
	const drafts = draftsIn(items);
	const failures = Map.groupBy(run.failures, ({ entry }) => entry);
	const refs = [...drafts.keys()].map((entry) => refOf(entry, locale));
	const contents = await loadEntries(root, refs);
	const places = new Map<string, Place>();
	for (const collection of collections) {
		const siteOf = await liveSiteOfDrafts(project, collection, locale);
		places.set(collection.handle, { addresses: await readAddresses(project, collection), siteOf });
	}

	const describe = async (content: Entry): Promise<Imported> => {
		const { collection, key } = content;
		const ref = { collection, key, locale };
		const entry = entryId(collection, key);
		const { addresses, siteOf } = places.get(collection)!;
		const { data, version } = (content.draft ?? content.live)!;
		const { held, version: imported } = drafts.get(entry)!;
		const isUntouched = !content.live && imported === version;
		const issues = (failures.get(entry) ?? [])
			// Whoever edited the entry has seen that a file is missing.
			.filter((failure) => isUntouched || !isMissingFile(failure))
			.map(issueOf);
		let state: ReportState = 'published';
		if (!content.live) {
			const { errors, taken } = await checkValues(project, ref, data, siteOf(key));
			for (const { handle, message } of [...errors, ...(taken ? [takenError(taken)] : [])]) {
				issues.push({ id: `${handle}:${message}`, column: handle, message });
			}
			const review = auth.reviews.get(ref);
			if (review?.status === 'changes' && review.version === version) {
				const message = 'The reviewer asked for changes';
				issues.push({ id: `review:${message}`, column: '', message });
			}
			state = issues.some(isBlocking)
				? 'attention'
				: review?.status === 'pending'
					? 'review'
					: held
						? 'held'
						: 'ready';
		}
		const slug = data.slug as string | undefined;
		const address = (content.live ? addresses.live : addresses.planned)(ref, slug);
		const title = titleOf(content);
		return { entry, title, address, state, held, issues, ref, content, isUntouched };
	};
	const found: Imported[] = [];
	// In parts, as `loadEntries` does it.
	for (let start = 0; start < contents.length; start += 100) {
		found.push(...(await Promise.all(contents.slice(start, start + 100).map(describe))));
	}
	return found;
}

export function groupIssues(imported: readonly Imported[]): ReportGroup[] {
	const groups = new Map<string, ReportGroup>();
	for (const { issues, state } of imported) {
		const isOpen = state !== 'published';
		// An entry with two missing files is one entry.
		for (const issue of new Map(issues.map((one) => [one.id, one])).values()) {
			if (!isOpen && isBlocking(issue)) continue;
			const { id, message, column, url } = issue;
			const group = groups.get(id);
			if (group) group.entries++;
			else {
				const blocks = isBlocking(issue);
				groups.set(id, {
					id,
					message,
					column,
					entries: 1,
					blocks,
					isFile: url !== undefined,
					isStub: message === STUB_LEFT,
					isParent: isCutOffMessage(message),
				});
			}
		}
	}
	return [...groups.values()].sort((a, b) => b.entries - a.entries);
}

/** The same problem of many entries is one line. Those that keep an entry out come first. */
export function groupProblems(problems: readonly ImportProblem[]): ImportIssue[] {
	const groups = new Map<string, ImportIssue>();
	for (const { title = '', column, level, message, fix } of problems) {
		const id = JSON.stringify([level, column, message]);
		const group = groups.get(id);
		if (!group) groups.set(id, { column, level, message, fix, entries: 1, examples: [title] });
		else {
			group.entries++;
			if (group.examples.length < 3) group.examples.push(title);
		}
	}
	const order = { error: 0, skipped: 1, warning: 2 };
	return [...groups.values()].sort(
		(a, b) => order[a.level] - order[b.level] || b.entries - a.entries,
	);
}

export function summarize(
	{ stored, run }: Pick<ReportContext, 'stored' | 'run'>,
	items: readonly JournalItem[],
	imported: readonly Imported[],
): Omit<ImportReport, 'may'> {
	const states = { ready: 0, held: 0, attention: 0, review: 0, published: 0 };
	for (const { state } of imported) states[state]++;
	const byId = new Map(imported.map((one) => [one.entry, one]));
	const { outcome } = run;
	const steps = run.steps.find(({ name }) => name === 'entries');
	const files = items.flatMap((item) => ('file' in item && item.new ? [item.asset] : []));
	return {
		total: imported.length,
		states,
		deleted: draftsIn(items).size - imported.length,
		issues: groupIssues(imported),
		missingFiles: imported.reduce(
			(sum, { issues, state }) =>
				state === 'published' ? sum : sum + issues.filter(({ url }) => url !== undefined).length,
			0,
		),
		assets: new Set(files).size,
		structure: items.filter((item) => 'collection' in item || 'taxonomy' in item).length,
		terms: items.filter((item) => 'term' in item).length,
		redirects: items.filter((item) => 'redirect' in item).length,
		menus: [
			...new Set(
				items.flatMap((item) => ('menu' in item && item.version !== undefined ? [item.menu] : [])),
			),
		],
		leftOut: stored.counts.errors + stored.counts.skipped + (steps?.failed ?? 0),
		outcome: outcome && {
			...outcome,
			failed: outcome.failed.flatMap(({ entry, message }) => {
				const one = byId.get(entry);
				return one && one.state !== 'published' ? [{ entry, title: one.title, message }] : [];
			}),
		},
	};
}
