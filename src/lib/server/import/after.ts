import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { importReviewMail, type Mailer } from '../access/mail.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { takenError } from '../content/content-errors.ts';
import { saveDraft } from '../content/drafts.ts';
import {
	AddressTakenError,
	EntryConflictError,
	EntryNotFoundError,
	InvalidFieldsError,
} from '../content/entry-errors.ts';
import { loadEntry } from '../content/entry-files.ts';
import { publishEntry } from '../content/publishing.ts';
import { endReview, publisherAccess, type People } from '../content/review-api.ts';
import { errorLog } from '../log.ts';
import type { Collection } from '../storage/collections.ts';
import { inWriteQueue } from '../storage/files.ts';
import { bringFile, filesFieldOf } from './bring-file.ts';
import { withFiles } from './to-rich-text.ts';
import type { Download } from './download.ts';
import type { ImportFailure, ImportOutcome } from './import-types.ts';
import type { ActiveImport, Imports, StoredImport, StoredRun } from './imports.ts';
import { addToJournal } from './journal.ts';
import {
	draftsIn,
	isMissingFile,
	journalOf,
	readImported,
	refOf,
	type Imported,
	type ReportContext,
} from './report.ts';
import { accessNow, Halt, ImportRefusedError, isDiskFailure, reasonOf } from './work.ts';

const logError = errorLog('Import');

/** What people do with a finished import. All of it goes on without the page, entry by entry. */
export interface AfterContext extends Omit<ReportContext, 'stored' | 'auth' | 'run'> {
	auth: People & { imports: Imports };
	access: Access;
	userId: string;
	stored: StoredImport;
	mailer: Mailer | undefined;
	/** Of the site, for the link in an email. */
	origin: string;
	download: Download;
}

/** For a sentence: `Blog, News and People`. */
const titlesOf = (collections: readonly Collection[]) =>
	new Intl.ListFormat('en').format(collections.map(({ title }) => title));

/** What the person may do with the entries of the import. */
export function mayAfter(access: Access, collections: readonly Collection[], locale: string) {
	const mayManage = canSection(access, 'import', 'manage');
	const mayAll = (right: 'publish' | 'edit') =>
		mayManage && collections.every(({ handle }) => can(access, right, handle, locale));
	const [publish, edit] = [mayAll('publish'), mayAll('edit')];
	return {
		publish,
		review: edit && !publish,
		retry: edit && canSection(access, 'assets', 'manage'),
		stubs: edit,
	};
}
type Right = keyof ReturnType<typeof mayAfter>;

/** Takes the only place for work, and gives it back at the end. */
export async function begin(
	{ auth, stored }: Pick<AfterContext, 'auth' | 'stored'>,
	kind: ActiveImport['kind'],
	prepare: (active: ActiveImport, run: StoredRun) => Promise<() => Promise<void>>,
): Promise<void> {
	const { imports } = auth;
	if (imports.active) throw new ImportRefusedError('Another import is working. Wait for its end.');
	// Before the place is taken: after that a run that the restart cut off looks like a working one.
	const run = imports.run(stored.id)!;
	const active: ActiveImport = { id: stored.id, kind, stop: new AbortController() };
	// Before anything is awaited, so two requests cannot both start.
	imports.active = active;
	try {
		const work = await prepare(active, run);
		active.finished = work()
			.catch(logError)
			.finally(() => (imports.active = undefined));
	} catch (error) {
		imports.active = undefined;
		throw error;
	}
}

/** Runs before each entry. */
async function guard(
	{ project, auth, userId, collections, stored }: AfterContext,
	active: ActiveImport,
	right: Right,
): Promise<void> {
	if (active.stop.signal.aborted) throw new Halt();
	const access = await accessNow(project.root, auth, userId);
	if (!mayAfter(access, collections, stored.locale)[right]) {
		throw new Halt('The role no longer allows this.');
	}
}

/** For people. Undefined when it is not about this entry only. */
export function refusalOf(error: unknown): string | undefined {
	if (error instanceof InvalidFieldsError) return error.message;
	if (error instanceof AddressTakenError) return takenError(error).message;
	if (error instanceof EntryConflictError) return 'It was changed meanwhile. Look at it first';
	if (error instanceof EntryNotFoundError) return 'It was deleted';
	return undefined;
}

/**
 * Publishes the entries that are ready, or sends them to `reviewer`. `expected` is how many the
 * person agreed to: with another number they have to look again.
 */
export function startPublishing(
	context: AfterContext,
	expected: number,
	reviewer: string | undefined,
): Promise<void> {
	const { project, auth, userId, collections, stored } = context;
	const { root } = project;
	const { id, locale } = stored;
	const kind = reviewer === undefined ? 'publish' : 'review';
	return begin(context, kind, async (active, run) => {
		const handles = collections.map(({ handle }) => handle);
		const requireReviewer = async () => {
			const account = reviewer === undefined ? undefined : auth.account(reviewer);
			for (const collection of handles) {
				if (!(await publisherAccess(root, account, { collection, locale }))) return undefined;
			}
			return account;
		};
		if (reviewer !== undefined && (reviewer === userId || !(await requireReviewer()))) {
			throw new ImportRefusedError('Choose someone who can publish these entries.');
		}
		const imported = await readImported({ ...context, run }, await journalOf(root, id));
		const ready = imported.filter(({ state }) => state === 'ready');
		if (ready.length !== expected || ready.length === 0) {
			throw new ImportRefusedError(
				'The entries changed after you opened the report. Look at the numbers again.',
			);
		}
		const progress = (active.progress = { done: 0, total: ready.length });

		const publishOne = async ({ ref, content }: Imported) => {
			const [open] = auth.copies.peopleOn(ref);
			if (open) return `${open.client.user.name} has it open now`;
			await publishEntry(project, ref, { live: undefined, draft: content.draft?.version });
			endReview(auth, ref, userId);
			return undefined;
		};
		const requestOne = ({ ref, content }: Imported) =>
			inWriteQueue(async () => {
				const draft = (await loadEntry(root, ref))?.draft;
				if (!draft || draft.version !== content.draft?.version) {
					throw new EntryConflictError(undefined);
				}
				const { version, data } = draft;
				auth.reviews.request(ref, {
					version,
					data,
					reviewer: reviewer!,
					requester: userId,
					note: '',
				});
				return undefined;
			});

		return async () => {
			const outcome: ImportOutcome = { kind, done: 0, total: ready.length, failed: [] };
			try {
				for (const one of ready) {
					await guard(context, active, kind);
					if (reviewer !== undefined && !(await requireReviewer())) {
						throw new Halt('The reviewer can no longer publish these entries.');
					}
					try {
						const refused = await (kind === 'publish' ? publishOne(one) : requestOne(one));
						if (refused) outcome.failed.push({ entry: one.entry, message: refused });
						else outcome.done++;
					} catch (error) {
						if (isDiskFailure(error)) throw error;
						const message = refusalOf(error);
						if (!message) logError(error);
						outcome.failed.push({
							entry: one.entry,
							message: message ?? 'Something went wrong on the server',
						});
					}
					progress.done++;
				}
			} catch (error) {
				if (!(error instanceof Halt)) logError(error);
				outcome.reason = reasonOf(error) ?? 'It was stopped.';
			}
			auth.imports.saveRun(id, { ...run, outcome });
			const who = auth.account(userId)?.name ?? 'A deleted user';
			const what = kind === 'publish' ? 'published' : 'sent for review';
			const isWhole = outcome.done === outcome.total;
			const message = `${who}: ${outcome.done} of ${outcome.total} entries ${what}`;
			auth.imports.log(id, 'publish', isWhole ? 'info' : 'warning', message);
			if (reviewer === undefined || outcome.done === 0) return;
			auth.notifications.addImport(
				'import-review',
				{ id, collections: handles, locale },
				reviewer,
				userId,
			);
			const account = auth.account(reviewer);
			if (!account) return;
			const query = new URLSearchParams({
				status: 'awaiting-review',
				...(handles.length === 1 && { collection: handles[0]! }),
				locale,
			});
			const mail = importReviewMail(
				{ requester: who, amount: outcome.done, collection: titlesOf(collections) },
				`${context.origin}/admin/entries?${query}`,
			);
			void context.mailer?.send(account.email, mail);
		};
	});
}

/** Tries once more to bring the files that are missing in entries nobody has edited. */
export function startRetry(context: AfterContext): Promise<void> {
	const { project, auth, userId, collections, stored, download } = context;
	const { root } = project;
	const { id, locale } = stored;
	return begin(context, 'files', async (active, run) => {
		const drafts = draftsIn(await journalOf(root, id));
		const seen = async (entry: string) => {
			const content = await loadEntry(root, refOf(entry, locale));
			const draft = content?.live ? undefined : content?.draft;
			return draft && draft.version === drafts.get(entry)?.version ? draft : undefined;
		};
		const missing: ImportFailure[] = [];
		for (const failure of run.failures) {
			if (isMissingFile(failure) && (await seen(failure.entry!))) missing.push(failure);
		}
		if (missing.length === 0) throw new ImportRefusedError('No file is missing any more.');
		const progress = (active.progress = { done: 0, total: missing.length });
		const source = { root, locale, userId, download, stop: active.stop.signal, onError: logError };
		const fieldOf = async (entry: string, field: string) => {
			const { collection } = refOf(entry, locale);
			const own = collections.find(({ handle }) => handle === collection)!;
			return filesFieldOf((await readBlueprint(root, own)).fields, field);
		};

		/** Undefined when the file is in its entry now. */
		const retry = async ({
			column,
			url,
			alt,
			entry,
		}: ImportFailure): Promise<string | undefined> => {
			const field = await fieldOf(entry!, column);
			if (!field) return 'The collection has no such field any more';
			const { asset, problem } = await bringFile(source, field, url!, alt);
			if (problem || !asset) return problem ?? 'Not found';
			return inWriteQueue(async () => {
				const draft = await seen(entry!);
				if (!draft) return 'The entry was edited. Add the file by hand';
				const found = [{ url: url!, asset: asset.id }];
				const changes = { [column]: withFiles(draft.data[column], found) };
				const saved = await saveDraft(project, refOf(entry!, locale), changes, {
					live: undefined,
					draft: draft.version,
				});
				const { version } = saved.draft!;
				const line = { ...drafts.get(entry!)!, version };
				const items = [
					{
						file: `retry:${asset.id}`,
						asset: asset.id,
						...(asset.isNew && { new: true as const }),
					},
					line,
				];
				await addToJournal(root, id, items);
				drafts.set(entry!, line);
				return undefined;
			});
		};

		return async () => {
			let brought = 0;
			let reason: string | undefined;
			let failures = run.failures;
			try {
				for (const failure of missing) {
					await guard(context, active, 'retry');
					let message: string | undefined;
					try {
						message = await retry(failure);
					} catch (error) {
						if (active.stop.signal.aborted) throw new Halt();
						message = refusalOf(error);
						if (!message) throw error;
					}
					failures = failures.flatMap((one) =>
						one !== failure ? [one] : message ? [{ ...failure, message }] : [],
					);
					// The order of the first import is kept in the list, so an object is found once.
					auth.imports.saveRun(id, { ...run, failures });
					if (message === undefined) brought++;
					progress.done++;
				}
			} catch (error) {
				if (!(error instanceof Halt)) logError(error);
				reason = reasonOf(error) ?? 'It was stopped.';
			}
			const who = auth.account(userId)?.name ?? 'A deleted user';
			const message = `${who}: ${brought} of ${missing.length} missing files brought${reason ? `. ${reason}` : ''}`;
			auth.imports.log(id, 'files', brought === missing.length ? 'info' : 'warning', message);
		};
	});
}
