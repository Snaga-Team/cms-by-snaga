import { statfs } from 'node:fs/promises';
import { entryId } from '../../relations.ts';
import { can, canSection, canSeo } from '../access/access.ts';
import type { Access, AccountSource } from '../access/access-types.ts';
import { findAssets } from '../assets/assets.ts';
import { readAddresses } from '../content/addresses.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { createEntry, freeKey, keyFrom } from '../content/drafts.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { listDeletedKeys, loadEntry } from '../content/entry-files.ts';
import type { Notifications } from '../content/notifications.ts';
import type { Project } from '../content/entry-types.ts';
import { errorLog } from '../log.ts';
import { importRedirects } from '../seo/redirects.ts';
import { refOf } from './report.ts';
import { ownersOf, relinkEntries } from './links.ts';
import { writeMenu } from './menus.ts';
import type { MenuPlan, PlannedItem } from './wordpress/menus.ts';
import { createTerm } from '../taxonomies/taxonomy-changes.ts';
import { idOf } from '../taxonomies/taxonomies.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { hashOf, inWriteQueue } from '../storage/files.ts';
import { schemaOf, type ReadyRow } from './check.ts';
import { ImportFileError } from './csv-read.ts';
import { bringFile, filesFieldOf, type AssetsField } from './bring-file.ts';
import { withFiles } from './to-rich-text.ts';
import { PAGES } from '../../admin-path.ts';
import type { Download } from './download.ts';
import type { ImportFailure, ImportStep, LogType } from './import-types.ts';
import type { ActiveImport, CheckResult, Imports, StoredImport, StoredRun } from './imports.ts';
import {
	addToJournal,
	closeJournal,
	openJournal,
	repairJournal,
	withJournal,
	type JournalItem,
	readJournals,
} from './journal.ts';
import { createStructure, type Structure } from './structure.ts';
import { accessNow, Halt, ImportRefusedError, isDiskFailure, reasonOf } from './work.ts';

const logError = errorLog('Import');

interface RunContext {
	project: Project;
	access: Access;
	userId: string;
	auth: AccountSource & {
		imports: Imports;
		notifications: Pick<Notifications, 'addImport'>;
	};
	download: Download;
}

/** What one collection gets. */
export interface ImportPart {
	collection: Collection;
	/** Of its blueprint. */
	fields: readonly Field[];
	ready: ReadyRow[];
	/** Changes with the fields of the collection. */
	schema: string;
}
/** A term that entries need and that the site does not have. */
export interface NewTerm {
	/** The one that `ready` uses for it. */
	id: string;
	taxonomy: string;
	slug: string;
	title: string;
}
export interface Prepared {
	found: CheckResult;
	parts: ImportPart[];
	/** New collections and taxonomies. `parts` can go to them. */
	structure?: Structure;
	terms: NewTerm[];
	/** Bytes that the disk needs for what is in the source itself. */
	size: number;
	/** Menus of the source, made as drafts after the entries. */
	menus?: MenuPlan[];
}
export interface ImportSource {
	kind: 'csv' | 'wordpress';
	/** Reads and checks everything once more. */
	prepare: () => Promise<Prepared>;
	/** Too long to wait for an answer. */
	isLong: boolean;
}

interface Needs {
	files: boolean;
	redirects: boolean;
	menus: boolean;
	terms: boolean;
	collections: boolean;
	taxonomies: boolean;
	/** Of the Visual Editor, by handle of the collection. */
	pages: ReadonlySet<string>;
}

/** The first right that is missing. */
function missingRight(
	access: Access,
	collections: readonly Collection[],
	locale: string,
	needs: Needs,
) {
	if (!canSection(access, 'import', 'manage')) return 'The role no longer allows to import.';
	for (const { handle, title } of collections) {
		const place = collections.length > 1 ? title : 'this collection';
		if (!can(access, 'create', handle, locale)) {
			return `The role does not allow to create entries in ${place}.`;
		}
		if (needs.pages.has(handle) && !can(access, 'design', handle, locale)) {
			return `The role does not allow to change pages of ${place} in the Visual Editor.`;
		}
	}
	const mayBuild =
		canSection(access, 'collections', 'manage') && canSection(access, 'blueprints', 'manage');
	if (needs.collections && !mayBuild) return 'The role does not allow to create collections.';
	if (needs.taxonomies && !canSection(access, 'taxonomies', 'manage')) {
		return 'The role does not allow to create taxonomies.';
	}
	if (needs.terms && !canSection(access, 'taxonomies', 'manage')) {
		return 'The entries need new terms, and the role does not allow to create them.';
	}
	if (needs.menus && !canSection(access, 'navigation', 'manage')) {
		return 'The file has menus, and the role does not allow to create them.';
	}
	if (needs.files && !canSection(access, 'assets', 'manage')) {
		return 'The file has addresses of pictures or files, and the role does not allow to upload to Assets.';
	}
	if (needs.redirects && !canSeo(access, 'redirects')) {
		return 'The file has old addresses, and the role does not allow to create redirects.';
	}
	return undefined;
}

const ROOM = 50 * 1024 * 1024;

/**
 * Starts the work, or goes on with it. Returns when it has begun: `imports.active.finished` is its
 * end. Everything is checked once more: before the return, or for a long source after it. Throws
 * `ImportRefusedError` and `ImportFileError`.
 */
export async function startImport(
	context: RunContext,
	stored: StoredImport,
	source: ImportSource,
): Promise<void> {
	const { userId, auth } = context;
	const { imports } = auth;
	const { id } = stored;
	if (imports.active) throw new ImportRefusedError('Another import is running. Wait for its end.');
	const before = imports.run(id);
	if (before?.state === 'done') throw new ImportRefusedError('This file is already imported.');
	if (before?.undo) {
		throw new ImportRefusedError('This import was undone. Import the file again as a new one.');
	}
	const active: ActiveImport = { id, kind: 'import', stop: new AbortController() };
	// Before anything is awaited, so two requests cannot both start.
	imports.active = active;
	const release = () => (imports.active = undefined);
	const run: StoredRun = {
		state: 'running',
		started: before?.started ?? new Date().toISOString(),
		steps: before?.steps ?? [],
		failures: before?.failures ?? [],
	};
	const begin = () => {
		imports.saveRun(id, run);
		const who = auth.account(userId)?.name ?? 'a deleted user';
		imports.log(id, 'start', 'info', `${before ? 'Continued' : 'Started'} by ${who}`);
	};
	if (source.isLong) {
		begin();
		active.finished = prepare(context, stored, source, active)
			.then(
				(work) => transfer(work.context, run, work),
				(error: unknown) => endRun(context, stored, run, error),
			)
			.finally(release);
		return;
	}
	try {
		const work = await prepare(context, stored, source, active);
		begin();
		active.finished = transfer(work.context, run, work).finally(release);
	} catch (error) {
		release();
		throw error;
	}
}

const noStructure: Structure = { taxonomies: [], collections: [] };

/** The last look before something is written. */
async function prepare(
	context: RunContext,
	stored: StoredImport,
	source: ImportSource,
	active: ActiveImport,
): Promise<Work & { context: Transfer }> {
	const { project, access, userId, auth } = context;
	const { root } = project;
	const { id, locale } = stored;
	// First, because the check reads what was already imported.
	await repairJournal(root, id, async (entry) => {
		const [collection, key] = entry.split('/') as [string, string];
		return (
			(await loadEntry(root, { collection, key, locale })) !== undefined ||
			(await listDeletedKeys(root, collection)).includes(key)
		);
	});
	const { found, parts, structure = noStructure, terms, size, menus = [] } = await source.prepare();
	const isSame =
		found.schema === stored.schema &&
		(['ready', 'errors', 'skipped'] as const).every(
			(name) => found.counts[name] === stored.counts[name],
		);
	auth.imports.update(id, userId, found);
	if (!isSame) {
		const message =
			'The site changed after the check, so the result is different now. Look at it and start again.';
		throw new ImportRefusedError(message);
	}
	const ready = parts.flatMap((part) => part.ready);
	if (ready.length === 0) {
		const thing = source.kind === 'csv' ? 'The file has no rows' : 'There is nothing';
		throw new ImportRefusedError(`${thing} to import.`);
	}
	const pages = new Set<string>();
	for (const { collection, fields, ready } of parts) {
		const handles = fields.filter(({ type }) => type === 'visual_editor').map((one) => one.handle);
		if (ready.some(({ data }) => handles.some((handle) => data[handle] !== undefined))) {
			pages.add(collection.handle);
		}
	}
	const needs: Needs = {
		files: ready.some(({ downloads }) => Object.keys(downloads).length > 0),
		redirects: ready.some(({ oldUrl }) => oldUrl !== undefined),
		menus: menus.length > 0,
		terms: terms.length > 0,
		collections: structure.collections.length > 0,
		taxonomies: structure.taxonomies.length > 0,
		pages,
	};
	const collections = parts.map(({ collection }) => collection);
	const missing = missingRight(access, collections, locale, needs);
	if (missing) throw new ImportRefusedError(missing);
	const { bavail, bsize } = await statfs(root);
	if (bavail * bsize < ROOM + 3 * size) {
		throw new ImportRefusedError('There is too little free space on the server.');
	}
	const { items } = await openJournal(root, id, {
		source: source.kind,
		locale,
		by: userId,
		started: new Date().toISOString(),
	});
	const next = { ...context, locale, id, needs, active, stored };
	return { context: next, parts, structure, terms, items, menus };
}

interface Transfer extends RunContext {
	id: string;
	stored: StoredImport;
	locale: string;
	needs: Needs;
	active: ActiveImport;
}
interface Work {
	menus: readonly MenuPlan[];
	parts: ImportPart[];
	structure: Structure;
	terms: readonly NewTerm[];
	/** Of the journal, from the times before. */
	items: readonly JournalItem[];
}

/** `error`: undefined when all of it is done. Nobody is told about what they stopped themselves. */
function endRun(
	{ auth, userId }: RunContext,
	{ id, collections, locale }: StoredImport,
	run: StoredRun,
	error?: unknown,
) {
	const { imports, notifications } = auth;
	const isDone = error === undefined;
	const isRefused = error instanceof ImportRefusedError || error instanceof ImportFileError;
	if (!isDone && !isRefused && !(error instanceof Halt)) logError(error);
	const reason = isDone ? undefined : isRefused ? error.message : reasonOf(error);
	const ended = new Date().toISOString();
	Object.assign(run, { state: isDone ? 'done' : 'stopped', reason, ended });
	imports.saveRun(id, run);
	const done = run.steps.find(({ name }) => name === 'entries')?.done ?? 0;
	if (isDone) imports.log(id, 'finish', 'info', `Import finished: ${done} imported`);
	else if (reason) imports.log(id, 'finish', 'error', `Import stopped at ${done}. ${reason}`);
	if (isDone || reason) {
		const kind = isDone ? 'import-done' : 'import-stopped';
		notifications.addImport(kind, { id, collections, locale }, userId);
	}
}

/** Never throws: how it ended is in the stored run. */
async function transfer(context: Transfer, run: StoredRun, work: Work): Promise<void> {
	const { project, auth, id, locale } = context;
	const save = () => auth.imports.saveRun(id, run);
	try {
		const entries = new Map(
			work.items.flatMap((item) => ('entry' in item ? [[item.row, item.entry] as const] : [])),
		);
		const ready = work.parts.flatMap((part) => part.ready);
		const isIn = new Set(ready.filter(({ source }) => entries.has(source)).map(({ row }) => row));
		// What failed is tried again. An entry that is there is not touched, so its failures stay.
		run.failures = run.failures.filter(({ row, column }) => isIn.has(row) && column !== 'old_url');
		const { structure } = work;
		const planned = new Set(structure.collections.map(({ collection }) => collection.handle));
		const guard = guardOf(context, work.parts, planned);
		const wanted = filesOf(work.parts, entries);
		const inTotal = (name: ImportStep['name'], total: number, done = 0) =>
			total > 0 ? [{ name, done, failed: 0, total }] : [];
		run.steps = [
			...inTotal('structure', structure.taxonomies.length + structure.collections.length),
			...inTotal('terms', work.terms.length),
			...inTotal('files', wanted.size),
			...inTotal('entries', ready.length, isIn.size),
			...inTotal('redirects', ready.filter(({ oldUrl }) => oldUrl !== undefined).length),
		];
		save();
		await createStructure(project, id, structure, work.items, guard, (made) => {
			const [[thing, handle]] = Object.entries(made) as [[string, string]];
			if (thing === 'collection') planned.delete(handle);
			stepOf(run, 'structure').done++;
			auth.imports.log(id, 'structure', 'info', `New ${thing}: ${handle}`);
			save();
		});
		const terms = await writeTerms(context, run, work.terms, guard, save);
		const brought = await bringFiles(context, run, wanted, work.items, guard, save);
		for (const part of work.parts) {
			await writeEntries(context, run, part, entries, { files: brought, terms }, guard, save);
		}
		await writeMenus(context, work.menus, terms, guard, save);
		await relinkEntries(project, locale);
		await writeRedirects(context, run, work.parts, entries, guard, save);
		await closeJournal(project.root, id);
		// Nothing needs it any more, and it can have personal data in it.
		await auth.imports.dropFile(project.root, id);
		endRun(context, context.stored, run);
	} catch (error) {
		endRun(context, context.stored, run, error);
	}
}

/** The plan with the terms that this import has created. One that failed leaves the old address. */
function withTerms(plan: MenuPlan, terms: MadeTerms): MenuPlan {
	const visit = (items: readonly PlannedItem[]): PlannedItem[] =>
		items.map(({ term, children, ...item }) => ({
			...item,
			term: term !== undefined && terms.has(term) ? terms.get(term) : term,
			children: visit(children),
		}));
	return { ...plan, items: visit(plan.items) };
}

/** Menus of the source. Each item points to an entry that the import made, or keeps its old address. */
async function writeMenus(
	{ project, auth, id, locale }: Transfer,
	plans: readonly MenuPlan[],
	terms: MadeTerms,
	guard: Guard,
	save: () => void,
): Promise<void> {
	for (const plan of plans) {
		await guard();
		const owners = await ownersOf(
			project.root,
			(await readJournals(project.root)).filter((one) => one.locale === locale),
		);
		const made = await writeMenu(project, { id, locale }, withTerms(plan, terms), owners);
		if (made.reason) {
			auth.imports.log(id, 'entries', 'warning', `Menu ${plan.title} was not made: ${made.reason}`);
			continue;
		}
		auth.imports.log(id, 'entries', 'info', `Menu ${plan.title} was made as a draft`);
		if (made.kept.length > 0) {
			const names = made.kept.slice(0, 3).join(', ');
			auth.imports.log(
				id,
				'entries',
				'warning',
				`Menu ${plan.title}: ${made.kept.length} items keep their old addresses (${names})`,
			);
		}
	}
	save();
}

/** Runs before each thing that is written: the person or the collection may have changed. */
function guardOf(
	context: Transfer,
	parts: readonly ImportPart[],
	/** Handles of collections that are still to be created. */
	planned: ReadonlySet<string>,
) {
	const { project, auth, userId, locale, needs, active } = context;
	const collections = parts.map(({ collection }) => collection);
	return async () => {
		if (active.stop.signal.aborted) throw new Halt();
		const missing = missingRight(
			await accessNow(project.root, auth, userId),
			collections,
			locale,
			needs,
		);
		if (missing) throw new Halt(missing);
		const all = await listCollections(project.root);
		for (const { collection, schema, ready } of parts) {
			if (planned.has(collection.handle) || ready.length === 0) continue;
			const now = all.find(({ handle }) => handle === collection.handle);
			const isSame = now && schemaOf(now, await readBlueprint(project.root, now)) === schema;
			if (!isSame) throw new Halt('The collection or its blueprint changed.');
		}
	};
}
type Guard = ReturnType<typeof guardOf>;

const stepOf = (run: StoredRun, name: ImportStep['name']) =>
	run.steps.find((step) => step.name === name)!;

/** The same address can be needed by fields with different containers. */
const placeOf = ({ container, folder }: AssetsField, url: string) =>
	hashOf(`${container}\n${folder}\n${url}`).slice(0, 16);
const assetsField = (fields: readonly Field[], handle: string) => filesFieldOf(fields, handle)!;

type Brought = Map<string, { asset: string } | { problem: string }>;

interface WantedFile {
	field: AssetsField;
	url: string;
	alt: string | undefined;
	/** An entry waits for it. Otherwise its entries are there already. */
	isNeeded: boolean;
}

type MadeTerms = ReadonlyMap<string, string | undefined>;

/** Returns the real id of each term by the one that the entries use. A failed one has none. */
async function writeTerms(
	{ project, auth, locale, id }: Transfer,
	run: StoredRun,
	terms: readonly NewTerm[],
	guard: Guard,
	save: () => void,
): Promise<MadeTerms> {
	const made = new Map<string, string | undefined>();
	if (terms.length === 0) return made;
	const step = stepOf(run, 'terms');
	for (const { id: planned, taxonomy, slug, title } of terms) {
		save();
		await guard();
		try {
			const term = await inWriteQueue(async () => {
				const texts = { title: { [locale]: title }, slug: { [locale]: slug } };
				const created = await createTerm(project, taxonomy, texts);
				const term = idOf(created);
				await addToJournal(project.root, id, [{ term, version: created.version }]);
				return term;
			});
			made.set(planned, term);
			step.done++;
		} catch (error) {
			if (isDiskFailure(error)) throw error;
			if (!(error instanceof InvalidFieldsError)) logError(error);
			made.set(planned, undefined);
			step.failed++;
		}
	}
	const type = step.failed > 0 ? 'warning' : 'info';
	auth.imports.log(id, 'terms', type, `Terms created: ${step.done} of ${step.total}`);
	save();
	return made;
}

/** Each file once, however many rows have it. */
function filesOf(
	parts: readonly ImportPart[],
	entries: ReadonlyMap<string, string>,
): Map<string, WantedFile> {
	const wanted = new Map<string, WantedFile>();
	for (const { fields, ready } of parts) {
		for (const { downloads, alts, source } of ready) {
			for (const [handle, urls] of Object.entries(downloads)) {
				const field = assetsField(fields, handle);
				for (const url of urls) {
					const place = placeOf(field, url);
					const isNeeded = !entries.has(source) || wanted.get(place)?.isNeeded === true;
					wanted.set(place, { field, url, alt: alts?.[url], isNeeded });
				}
			}
		}
	}
	return wanted;
}

async function bringFiles(
	{ project, auth, userId, locale, active, id, download }: Transfer,
	run: StoredRun,
	wanted: ReadonlyMap<string, WantedFile>,
	items: Work['items'],
	guard: Guard,
	save: () => void,
): Promise<Brought> {
	const { root } = project;
	const brought: Brought = new Map();
	if (wanted.size === 0) return brought;
	const step = stepOf(run, 'files');
	const before = new Map(
		items.flatMap((item) => ('file' in item ? [[item.file, item.asset] as const] : [])),
	);
	const there = await findAssets(root, new Set(before.values()));

	const source = { root, locale, userId, download, stop: active.stop.signal, onError: logError };
	for (const [place, { field, url, alt, isNeeded }] of wanted) {
		const known = before.get(place);
		if (known && there.has(known)) {
			brought.set(place, { asset: known });
			step.done++;
			continue;
		}
		if (!isNeeded) {
			step.failed++;
			continue;
		}
		save();
		await guard();
		const { asset, problem } = await bringFile(source, field, url, alt).catch((error: unknown) => {
			throw active.stop.signal.aborted ? new Halt() : error;
		});
		if (asset) {
			const item = { file: place, asset: asset.id, ...(asset.isNew && { new: true as const }) };
			await inWriteQueue(() => addToJournal(root, id, [item]));
		}
		if (problem || !asset) {
			brought.set(place, { problem: problem ?? 'Not found' });
			step.failed++;
		} else {
			brought.set(place, { asset: asset.id });
			step.done++;
		}
	}
	auth.imports.log(id, 'files', 'info', `Files in Assets: ${step.done} of ${step.total}`);
	save();
	return brought;
}

/** Without the message of a field, which can repeat its value. */
const lineAbout = (
	what: string,
	{ row, column, url, entry, message }: ImportFailure,
): [LogType, string] => {
	const place = [`${what} ${row}`, column].filter(Boolean).join(', ');
	if (url !== undefined) {
		return ['warning', `${place}: a file is missing. ${message}`];
	}
	if (entry !== undefined) return ['warning', `${place}: ${message}`];
	return [
		'error',
		`${what} ${row}: the entry was not created${column && `, ${column} was not accepted`}`,
	];
};
/** What a number of a row stands for. */
const thingOf = ({ from }: StoredImport) => (from ? 'Entry' : 'Row');

async function writeEntries(
	{ project, auth, userId, locale, id, stored }: Transfer,
	run: StoredRun,
	{ collection, fields, ready }: ImportPart,
	entries: Map<string, string>,
	{ files, terms }: { files: Brought; terms: MadeTerms },
	guard: Guard,
	save: () => void,
): Promise<void> {
	const { root } = project;
	const step = stepOf(run, 'entries');
	const what = thingOf(stored);
	const earlier = await findEarlier(root, locale);
	const fail = (...failures: ImportFailure[]) => {
		run.failures.push(...failures);
		for (const failure of failures) auth.imports.log(id, 'entries', ...lineAbout(what, failure));
	};
	for (const one of parentFirst(ready)) {
		const { row, source, data, downloads, alts, held, addresses, parent } = one;
		if (entries.has(source)) continue;
		const about = stored.from ? { row, title: String(data.title) } : { row };
		save();
		await guard();
		const failures: ImportFailure[] = [];
		const values = { ...data };
		// A page goes under its parent when the parent was made. Otherwise it stays at the top.
		const isNested = parent !== undefined && collection.handle === PAGES;
		const above = isNested ? (entries.get(parent) ?? (await earlier(parent))) : undefined;
		const parentKey = above?.split('/')[1];
		if (isNested && !above) {
			failures.push({
				...about,
				column: '',
				message: 'The parent page was not made, so this page goes to the top level',
			});
		}
		for (const { handle, type } of fields) {
			if (type !== 'taxonomy' || !Array.isArray(values[handle])) continue;
			const uses = values[handle] as { term: string }[];
			const known = uses.flatMap(({ term }) => {
				if (!terms.has(term)) return [{ term }];
				const made = terms.get(term);
				return made ? [{ term: made }] : [];
			});
			values[handle] = known;
			if (known.length < uses.length) {
				failures.push({ ...about, column: handle, message: 'A new term could not be created' });
			}
		}
		for (const [handle, urls] of Object.entries(downloads)) {
			const found = urls.flatMap((url) => {
				const file = files.get(placeOf(assetsField(fields, handle), url));
				if (file && 'asset' in file) return [{ url, asset: file.asset }];
				const message = file?.problem ?? 'Not found';
				failures.push({ ...about, column: handle, message, url, alt: alts?.[url] });
				return [];
			});
			if (found.length > 0) values[handle] = withFiles(values[handle], found);
		}
		try {
			const entry = await inWriteQueue(async () => {
				const key = await freeKey(root, collection.handle, keyFrom(values));
				const target = {
					collection: collection.handle,
					locale,
					key,
					...(parentKey && { parent: parentKey }),
				};
				const entry = entryId(collection.handle, key);
				const line = {
					row: source,
					entry,
					...(held && { held }),
					...(addresses && addresses.length > 0 && { addresses }),
				};
				await withJournal(root, id, line, async () => {
					const { draft } = await createEntry(project, target, values, userId);
					return draft?.version;
				});
				return entry;
			});
			entries.set(source, entry);
			fail(...failures.map((failure) => ({ ...failure, entry })));
			step.done++;
		} catch (error) {
			if (isDiskFailure(error)) throw error;
			step.failed++;
			if (error instanceof InvalidFieldsError) {
				fail(...error.errors.map(({ handle, message }) => ({ ...about, column: handle, message })));
				continue;
			}
			logError(error);
			fail({ ...about, column: '', message: 'The entry could not be written' });
		}
	}
	save();
}

/** Finds a page that an import before has made, by its name in the source. */
async function findEarlier(root: string, locale: string) {
	const made = (await readJournals(root))
		.filter((journal) => journal.locale === locale)
		.flatMap(({ items }) => items)
		.filter((item) => 'entry' in item)
		.filter(({ entry }) => entry.startsWith(entryId(PAGES, '')));
	const byRow = Map.groupBy(made, ({ row }) => row);
	return async (source: string): Promise<string | undefined> => {
		for (const { entry } of byRow.get(source)?.toReversed() ?? []) {
			if (await loadEntry(root, refOf(entry, locale))) return entry;
		}
		return undefined;
	};
}

/**
 * The rows with each parent before its children, as they come otherwise. A parent that is not
 * among the rows does not hold the order back. A loop of parents is left as it is.
 */
function parentFirst<T extends { source: string; parent?: string | undefined }>(
	rows: readonly T[],
): T[] {
	const bySource = new Map(rows.map((row) => [row.source, row]));
	const done = new Set<string>();
	const out: T[] = [];
	const visit = (row: T, trail: ReadonlySet<string>) => {
		if (done.has(row.source) || trail.has(row.source)) return;
		const up = row.parent === undefined ? undefined : bySource.get(row.parent);
		if (up) visit(up, new Set([...trail, row.source]));
		if (done.has(row.source)) return;
		done.add(row.source);
		out.push(row);
	};
	for (const row of rows) visit(row, new Set());
	return out;
}

async function writeRedirects(
	{ project, auth, locale, id, stored }: Transfer,
	run: StoredRun,
	parts: readonly ImportPart[],
	entries: ReadonlyMap<string, string>,
	guard: Guard,
	save: () => void,
): Promise<void> {
	const { root } = project;
	const rows = parts.flatMap(({ collection, ready }) =>
		ready
			.filter(({ oldUrl, source }) => oldUrl !== undefined && entries.has(source))
			.map((one) => ({ ...one, collection })),
	);
	if (rows.length === 0) return;
	const step = stepOf(run, 'redirects');
	await guard();
	const places = new Map<string, Awaited<ReturnType<typeof readAddresses>>>();
	for (const { collection } of rows) {
		const { handle } = collection;
		if (!places.has(handle)) places.set(handle, await readAddresses(project, collection));
	}
	const wanted = rows.map(({ oldUrl, source, data, collection }) => {
		const entry = entries.get(source)!;
		const { planned } = places.get(collection.handle)!;
		const address = planned(refOf(entry, locale), data.slug as string | undefined);
		return { from: oldUrl!, to: { entry, locale }, address };
	});
	const { problems } = await inWriteQueue(async () => {
		const result = await importRedirects(project, wanted);
		await addToJournal(
			root,
			id,
			result.added.map((redirect) => ({ redirect })),
		);
		return result;
	});
	problems.forEach((message, index) => {
		if (!message) return;
		const { row, source, data } = rows[index]!;
		const about = stored.from ? { row, title: String(data.title) } : { row };
		run.failures.push({ ...about, column: 'old_url', message, entry: entries.get(source)! });
		const line = `${thingOf(stored)} ${row}: the redirect was not created`;
		auth.imports.log(id, 'redirects', 'warning', line);
	});
	step.failed = problems.filter(Boolean).length;
	step.done = rows.length - step.failed;
	auth.imports.log(id, 'redirects', 'info', `Redirects that wait for publish: ${step.done}`);
	save();
}
