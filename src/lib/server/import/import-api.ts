import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import type { ApiContext } from '../api-context.ts';
import { csvResponse, toCsvFile } from '../csv.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { apiError, diskError, forbidden, limitBody, notFound, readBody } from '../responses.ts';
import { type Collection, listCollections } from '../storage/collections.ts';
import { checkCsv } from './csv-source.ts';
import { ImportFileError } from './csv-read.ts';
import type { PreviewList, PreviewView } from './import-types.ts';
import { createDownload, type Download } from './download.ts';
import type {
	ImportList,
	ImportReport,
	ImportRow,
	ImportTemplate,
	ImportView,
	ReportEntries,
	ReportLog,
	ImportUndo,
	UndoResult,
} from './import-types.ts';
import { loadEntries, loadShownEntry, titleOf } from '../content/entry-files.ts';
import { entryId } from '../../relations.ts';
import { DAY, KEPT_DAYS } from '../content/deleted.ts';
import { expiresAt, type Imports, type StoredImport, type StoredRun } from './imports.ts';
import { mayAfter, startPublishing, startRetry } from './after.ts';
import { pageOf, searched } from './report-pages.ts';
import { groupIssues, groupProblems, journalOf, readImported, summarize, refOf } from './report.ts';
import { removeStubs, stubGroups } from './stubs.ts';
import { agentPrompt } from './agent-prompt.ts';
import { startImport, type ImportSource, type Prepared } from './run.ts';
import { entriesOf, previewOf } from './preview.ts';
import { pageAddressOf, rowOf } from './import-page.ts';
import { columnsOf, openTarget } from './template.ts';
import { ImportRefusedError } from './work.ts';
import { mayUndo, reviewUndo, startUndo } from './undo.ts';
import { handleWordPressApi, isWordPressUpload } from './wordpress/wordpress-api.ts';
import { wordPressSource } from './wordpress/transfer.ts';
import type { WpImports } from './wordpress/wordpress-imports.ts';
import { listReviewers, type People } from '../content/review-api.ts';

const MOST_MEGABYTES = 10;
/** So many problems fit on the screen. */
const MOST_SHOWN = 200;

/** The body is a file, so the usual limit does not fit it. */
export const isImportUpload = (method: string, path: string) =>
	(method === 'POST' && path === 'import/csv') || isWordPressUpload(method, path);

export interface ImportContext extends Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'request' | 'path' | 'query' | 'mailer'
> {
	auth: People & { imports: Imports; wpImports: WpImports };
}

const localesFor = (
	{ project, access }: Pick<ImportContext, 'project' | 'access'>,
	{ handle }: Pick<Collection, 'handle'>,
) =>
	project.config.sites
		.map(({ locale }) => locale)
		.filter((locale) => can(access, 'create', handle, locale));

/** Pages are a tree and mostly made in the Visual Editor. A row has no place for either. */
const isTarget = ({ handle }: Collection) => handle !== PAGES;

export async function handleImportApi(
	context: ImportContext,
	download: Download = createDownload(),
): Promise<Response> {
	const { project, access, userId, request, path, query } = context;
	const { root } = project;
	if (!canSection(access, 'import', 'view')) return notFound();
	const mayManage = canSection(access, 'import', 'manage');
	const [, id, action, ...rest] = path.split('/');
	if (id === 'wordpress') return handleWordPressApi(context);
	if (rest.length > 0) return notFound();
	const { method } = request;
	const collections = await listCollections(root);

	if (id === undefined) {
		if (method !== 'GET') return notFound();
		const targets = collections.filter(isTarget).flatMap((collection) => {
			const locales = mayManage ? localesFor(context, collection) : [];
			const { handle, title } = collection;
			return locales.length > 0 ? [{ handle, title, locales }] : [];
		});
		const rows = context.auth.imports.list().flatMap((one) => describe(context, collections, one));
		return json({ rows, mayManage, targets } satisfies ImportList);
	}

	if (id === 'csv') {
		if (!mayManage) return forbidden();
		const locale = query.get('locale') ?? '';
		const collection = collections.find(({ handle }) => handle === query.get('collection'));
		if (!collection || !isTarget(collection) || !localesFor(context, collection).includes(locale)) {
			return notFound();
		}
		if (action === undefined && method === 'POST') return check(context, { collection, locale });
		if (method !== 'GET' || (action !== undefined && action !== 'template')) return notFound();
		const target = await openTarget(project, access, collection, locale);
		const columns = columnsOf(target);
		if (action === undefined) {
			return json({ columns, leftOut: target.leftOut } satisfies ImportTemplate);
		}
		const rows = [columns.map(({ name }) => name), columns.map(({ example }) => example)];
		return csvResponse(`${collection.handle}-${locale}-template.csv`, toCsvFile(rows));
	}

	const stored = context.auth.imports.get(id);
	const [row] = stored ? describe(context, collections, stored) : [];
	if (!stored || !row) return notFound();
	const own = collections.filter(({ handle }) => stored.collections.includes(handle));
	if (action === undefined && method === 'DELETE') {
		if (!mayManage) return forbidden();
		if (context.auth.imports.working?.id === stored.id) {
			return apiError(409, 'running', 'The import is running. Stop it first.');
		}
		await context.auth.imports.remove(root, stored.id);
		return new Response(null, { status: 204 });
	}
	if (method === 'POST' && (action === 'start' || action === 'stop')) {
		if (!mayManage) return forbidden();
		if (row.collections.some((one) => !localesFor(context, one).includes(stored.locale))) {
			return forbidden();
		}
		if (action === 'start') {
			// Drafts and private entries of a whole site: only for the one who uploaded it.
			if (stored.from && stored.user !== userId) return forbidden();
			if (isFileOver(stored)) {
				return apiError(409, 'refused', 'The uploaded file is deleted. Upload it again.');
			}
			return begin(async () => {
				const source = stored.from
					? wordPressSource(context, stored, stored.from)
					: csvSource(context, own, stored);
				await startImport({ ...context, download }, stored, source);
			});
		}
		const { active } = context.auth.imports;
		if (!active) context.auth.imports.stopOther(stored.id);
		if (active?.id === stored.id && !active.stop.signal.aborted) {
			active.stop.abort();
			const who = context.auth.account(userId)?.name ?? 'a deleted user';
			context.auth.imports.log(stored.id, 'finish', 'info', `Stopped by ${who}`);
		}
		return json({ stopping: true });
	}
	if (method === 'GET' && action === 'preview') {
		// For the one who uploaded an export, and only while nothing has been written: as for a missing import.
		if (!mayPreview(context, own, stored)) return notFound();
		if (context.auth.imports.run(stored.id)) {
			return apiError(409, 'refused', 'The import has started. Its preview is no longer shown.');
		}
		return answerPreview(context, own, stored, query.get('entry'));
	}
	const run = context.auth.imports.run(stored.id);
	const items = run ? await journalOf(root, stored.id) : [];
	// It has written something, and has not been undone.
	const isUndoable =
		run !== undefined &&
		run.steps.length > 0 &&
		run.state !== 'running' &&
		run.state !== 'undone' &&
		items.length > 0;
	const maySeeUndo = isUndoable && mayUndo(access, own, stored.locale, items);
	if (action === 'undo') {
		if (method !== 'GET' && method !== 'POST') return notFound();
		if (!mayManage) return forbidden();
		if (!isUndoable) return apiError(409, 'refused', 'There is nothing to undo.');
		if (!maySeeUndo) return forbidden();
		const undoing = { ...context, collections: own, stored };
		if (method === 'GET') {
			try {
				return json(await reviewUndo(undoing));
			} catch (error) {
				return diskError(error);
			}
		}
		const body = await readBody(request, undoSchema);
		if (body.response) return body.response;
		return begin(() => startUndo(undoing, body.data.edited, body.data.seen));
	}
	if (run?.state === 'done' || run?.state === 'undone') {
		const answer = await answerDone({ ...context, download }, own, stored, run, action);
		if (answer) return answer;
	}
	if (method !== 'GET') return notFound();
	const { problems, encoding, separator, titles, plan, from } = stored;
	if (action === undefined) {
		const { failures = [], outcome: _, undo, ...shown } = run ?? {};
		const { working } = context.auth.imports;
		const work = working?.id === stored.id ? working : undefined;
		return json({
			...row,
			mayManage,
			mayUndo: maySeeUndo,
			undo: await undoOf(root, stored, undo),
			continueUntil:
				run?.state === 'stopped' && !run.undo && !isFileOver(stored)
					? expiresAt(stored.checked)
					: undefined,
			encoding,
			separator,
			titles,
			problems: problems.slice(0, MOST_SHOWN),
			totalProblems: problems.length,
			issues: from ? groupProblems(problems) : [],
			plan,
			from: from && context.auth.wpImports.get(from.export) ? from.export : undefined,
			run: 'state' in shown ? shown : undefined,
			work: work && { kind: work.kind, done: 0, total: 0, ...work.progress },
			failures: failures.slice(0, MOST_SHOWN),
			totalFailures: failures.length,
		} satisfies ImportView);
	}
	if (action !== 'problems') return notFound();
	const head = [from ? 'Entry' : 'Row', 'Column', 'Kind', 'Problem', 'How to fix'];
	const lines = problems.map(({ row, title, column, level, message, fix = '' }) => [
		title ?? row,
		column,
		level,
		message,
		fix,
	]);
	return csvResponse(
		`${stored.collections.join('-')}-${stored.locale}-problems.csv`,
		toCsvFile([head, ...lines]),
	);
}

/** Nothing for a check with a collection that the person may not see, or that is gone. */
function describe(
	{ access, auth }: { access: Access; auth: ImportContext['auth'] },
	collections: readonly Collection[],
	one: ReturnType<Imports['list']>[number],
): ImportRow[] {
	const { id, file, locale, counts, checked, user, from } = one;
	const run = auth.imports.run(id);
	const state = run?.state ?? 'checked';
	const hasWritten = run !== undefined && (state === 'done' || run.steps.length > 0);
	// A new collection is there from the first step on. Before that only its title is known.
	const moves = state === 'done' ? [] : Object.values(from?.choice.types ?? {});
	const own = one.collections.flatMap((name) => {
		const known = collections.find(({ handle }) => handle === name);
		const title = moves.find(({ collection }) => collection.trim() === name)?.create?.title;
		return known ?? (title ? { handle: name, title } : []);
	});
	if (own.length < one.collections.length) return [];
	if (!own.every(({ handle }) => can(access, 'view', handle, locale))) return [];
	return [
		{
			id,
			file,
			source: from ? 'wordpress' : 'csv',
			collections: own.map(({ handle, title }) => ({ handle, title })),
			locale,
			counts,
			by: auth.account(user)?.name,
			checked,
			state,
			expires: expiresAt(checked, hasWritten),
		},
	];
}

/** A file with personal data stays a week, the import itself a month. */
const isFileOver = ({ checked }: StoredImport) => Date.parse(expiresAt(checked)) <= Date.now();

const undoSchema = z.strictObject({
	/** Also the drafts that people have changed. */
	edited: z.boolean(),
	/** Of the plan that the person agreed to. */
	seen: z.string(),
});

const stubSchema = z.strictObject({
	/** Of the group, as the list gives it. */
	key: z.string(),
});

const publishSchema = z.strictObject({
	/** How many entries the person agreed to. */
	entries: z.number().int(),
	/** Without the right to publish. */
	reviewer: z.string().optional(),
});

/** What there is only after the import. Undefined for the rest. */
async function answerDone(
	context: ImportContext & { download: Download },
	collections: Collection[],
	stored: StoredImport,
	run: StoredRun,
	action: string | undefined,
): Promise<Response | undefined> {
	const { project, access, auth, userId, request, query } = context;
	const { root } = project;
	const { id, locale } = stored;
	const { method } = request;
	const isUndone = run.state === 'undone';
	const may = isUndone
		? { publish: false, review: false, retry: false, stubs: false }
		: mayAfter(access, collections, locale);
	const report = { project, auth, collections, stored, run };

	if (method === 'GET' && action === 'report') {
		const items = await journalOf(root, id);
		const imported = await readImported(report, items);
		const site = isUndone ? undefined : stored.from?.site;
		const blocks = site ? await stubGroups({ project, id, locale, items }) : [];
		const agent = site
			? agentPrompt({
					site,
					collections: stored.collections,
					blocks: blocks.map(({ name }) => name),
				})
			: undefined;
		return json({
			...summarize(report, items, imported),
			agent,
			may,
		} satisfies ImportReport);
	}
	if (method === 'GET' && action === 'entries') {
		const imported = await readImported(report, await journalOf(root, id));
		const matches = searched(query);
		const [state, issue] = [query.get('state'), query.get('issue')];
		const found = imported.filter(
			(one) =>
				(!state || one.state === state) &&
				(!issue || one.issues.some(({ id }) => id === issue)) &&
				matches(one.title, one.address),
		);
		const page = pageOf(imported.length, found, query);
		return json({
			...page,
			rows: page.rows.map(({ entry, title, address, state, held, issues }) => ({
				entry,
				title,
				address,
				state,
				held,
				issues,
			})),
			issues: groupIssues(imported).map(({ id, message, column }) => ({ id, message, column })),
		} satisfies ReportEntries);
	}
	if (method === 'GET' && (action === 'log' || action === 'log-file')) {
		const all = auth.imports.logOf(id);
		if (action === 'log-file') {
			const lines = all.map(({ time, step, type, message }) => [time, step, type, message]);
			const text = toCsvFile([['Time', 'Step', 'Type', 'Event'], ...lines]);
			return csvResponse(`import-${stored.collections.join('-')}-${locale}-log.csv`, text);
		}
		const matches = searched(query);
		const [type, step] = [query.get('type'), query.get('step')];
		const found = all.filter(
			(one) => (!type || one.type === type) && (!step || one.step === step) && matches(one.message),
		);
		// Whole, so that it can be copied.
		return json({ rows: found } satisfies ReportLog);
	}
	if (method === 'GET' && action === 'reviewers') {
		if (!may.review) return forbidden();
		const lists = await Promise.all(
			collections.map(({ handle }) =>
				listReviewers(root, auth, { collection: handle, locale }, userId),
			),
		);
		// Who can publish in all of them.
		const all = lists[0]!.filter(({ id }) =>
			lists.every((list) => list.some((one) => one.id === id)),
		);
		return json(all);
	}
	if (action === 'stubs') {
		const items = await journalOf(root, id);
		if (method === 'GET') return json(await stubGroups({ project, id, locale, items }));
		if (method !== 'POST') return undefined;
		if (!may.stubs) return forbidden();
		if (auth.imports.working?.id === id) {
			throw new ImportRefusedError('The import is working. Wait for its end.');
		}
		const body = await readBody(request, stubSchema);
		if (body.response) return body.response;
		return json(await removeStubs({ project, id, locale, items }, body.data.key));
	}
	if (method !== 'POST' || (action !== 'publish' && action !== 'retry')) return undefined;
	const after = { ...context, ...report, origin: new URL(request.url).origin };
	if (action === 'retry') {
		return may.retry ? begin(() => startRetry(after)) : forbidden();
	}
	const body = await readBody(request, publishSchema);
	if (body.response) return body.response;
	const { entries, reviewer } = body.data;
	if (reviewer === undefined ? !may.publish : !may.review) return forbidden();
	return begin(() => startPublishing(after, entries, reviewer));
}

/** With the titles of entries that are still there. */
async function undoOf(
	root: string,
	{ locale }: StoredImport,
	undo: ImportUndo | undefined,
): Promise<UndoResult | undefined> {
	if (!undo) return undefined;
	const left = await loadEntries(
		root,
		undo.failed.map(({ entry }) => refOf(entry, locale)),
		loadShownEntry,
	);
	const titles = new Map(left.map((one) => [entryId(one.collection, one.key), titleOf(one)]));
	return {
		...undo,
		until: new Date(Date.parse(undo.at) + KEPT_DAYS * DAY).toISOString(),
		failed: undo.failed.flatMap(({ entry, message }) => {
			const title = titles.get(entry);
			return title === undefined ? [] : [{ entry, title, message }];
		}),
	};
}

/** What a preview needs of the import: the one who prepares it, in every collection that it writes to. */
export type PreviewContext = Pick<ImportContext, 'project' | 'access' | 'userId' | 'auth'>;

export function mayPreview(
	context: PreviewContext,
	own: Collection[],
	stored: StoredImport,
): boolean {
	const { access, userId } = context;
	if (!canSection(access, 'import', 'manage')) return false;
	if (stored.from && stored.user !== userId) return false;
	return (
		own.length === stored.collections.length &&
		own.every((one) => localesFor(context, one).includes(stored.locale))
	);
}

/** What the import would write, read as the transfer reads it. Throws what the source refuses. */
export function prepareOf(
	context: PreviewContext,
	own: Collection[],
	stored: StoredImport,
): Promise<Prepared> {
	const { userId, auth } = context;
	const now = Date.now();
	const isSame = last?.imports === auth.imports && last.id === stored.id && last.userId === userId;
	if (last && isSame && now - last.at < KEPT_FOR) return last.prepared;
	const source = stored.from
		? wordPressSource(context, stored, stored.from)
		: csvSource(context, own, stored);
	const prepared = source.prepare();
	const mine = { imports: auth.imports, id: stored.id, userId, at: now, prepared };
	last = mine;
	const forget = () => {
		if (last === mine) last = undefined;
	};
	prepared.catch(forget);
	setTimeout(forget, KEPT_FOR).unref();
	return prepared;
}

/**
 * One preview asks several times: for the list, the fields, the page and each of its pictures. A big
 * export takes seconds to read, so the last answer stays for a moment. The rights are checked before
 * it, each time.
 */
const KEPT_FOR = 20_000;
let last:
	| { imports: Imports; id: string; userId: string; at: number; prepared: Promise<Prepared> }
	| undefined;

/**
 * The entries that an import would write, or the fields of one of them. Reads the file once more and
 * writes nothing. Entries with errors are not in the list: the check shows them.
 */
async function answerPreview(
	context: ImportContext,
	own: Collection[],
	stored: StoredImport,
	key: string | null,
): Promise<Response> {
	let prepared: Prepared;
	try {
		prepared = await prepareOf(context, own, stored);
	} catch (error) {
		if (error instanceof ImportRefusedError || error instanceof ImportFileError) {
			return apiError(409, 'refused', error.message);
		}
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			const message = 'The file of the import is deleted, so there is nothing to preview.';
			return apiError(409, 'refused', message);
		}
		return diskError(error);
	}
	if (key === null) return json({ entries: entriesOf(prepared.parts) } satisfies PreviewList);
	const view = previewOf(prepared.parts, prepared.terms, key);
	const found = rowOf(prepared.parts, key);
	if (!view || !found) return notFound();
	const page = await pageAddressOf(context.project, stored, prepared.parts, found);
	const source = stored.from ? 'wordpress' : 'csv';
	const oldPage = found.row.link;
	return json({ ...view, page, source, oldPage } satisfies PreviewView);
}

function csvSource(
	{ project, access, userId, auth }: PreviewContext,
	[collection]: Collection[],
	{ id, locale }: StoredImport,
): ImportSource {
	return {
		kind: 'csv',
		isLong: false,
		async prepare() {
			const bytes = await auth.imports.read(project.root, id);
			const target = { collection: collection!, locale };
			const { ready, ...found } = await checkCsv(project, access, userId, target, bytes, id);
			const { fields } = await readBlueprint(project.root, collection!);
			const parts = [{ collection: collection!, fields, ready, schema: found.schema }];
			return { found: { ...found, plan: [] }, parts, terms: [], size: bytes.length };
		},
	};
}

/** The work goes on after the answer. */
async function begin(work: () => Promise<void>): Promise<Response> {
	try {
		await work();
		return json({ started: true }, { status: 202 });
	} catch (error) {
		if (error instanceof ImportRefusedError || error instanceof ImportFileError) {
			return apiError(409, 'refused', error.message);
		}
		return diskError(error);
	}
}

async function check(
	{ project, access, userId, request, query, auth }: ImportContext,
	target: { collection: Collection; locale: string },
): Promise<Response> {
	const limited = await limitBody(request, MOST_MEGABYTES * 1024 * 1024);
	if (!limited) {
		const message = `The file is larger than ${MOST_MEGABYTES} MB. Split it into several files.`;
		return apiError(413, 'too-large', message);
	}
	const bytes = new Uint8Array(await limited.arrayBuffer());
	try {
		const { ready: _, ...found } = await checkCsv(project, access, userId, target, bytes);
		// Only shown to people. It never becomes a path.
		const file = (query.get('name') ?? '').replace(/\p{C}/gu, '').slice(0, 200) || 'file.csv';
		const id = await auth.imports.add(project.root, bytes, {
			file,
			collections: [target.collection.handle],
			locale: target.locale,
			user: userId,
			...found,
			plan: [],
		});
		return json({ id }, { status: 201 });
	} catch (error) {
		if (error instanceof ImportFileError) return apiError(422, 'refused', error.message);
		return diskError(error);
	}
}
