import { PAGES } from '../../admin-path.ts';
import { entryId } from '../../relations.ts';
import { can, canSection, canSeo } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { deleteAsset } from '../assets/asset-changes.ts';
import type { Asset } from '../assets/asset-schemas.ts';
import { findAssets } from '../assets/assets.ts';
import { findReferences } from '../assets/references.ts';
import { assetIdsIn, termIdsIn } from '../blueprints/references-in.ts';
import { deleteGuard, NotAllowedError } from '../content/deleted-api.ts';
import { deleteEntry, KeyTakenError } from '../content/deleted.ts';
import { listRefs, loadEntries, readTree } from '../content/entry-files.ts';
import type { Entry, EntryRef, SeenVersions } from '../content/entry-types.ts';
import { forgetEntry } from '../content/review-api.ts';
import { ancestorsOf } from '../content/tree.ts';
import { deleteSet } from '../globals/global-changes.ts';
import { reviewDeletion } from '../globals/global-impact.ts';
import { listVersions, readSet } from '../globals/globals.ts';
import { errorLog } from '../log.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { deleteRedirects, readRedirects } from '../seo/redirects.ts';
import type { Redirect } from '../seo/redirect-schemas.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { hashOf, inWriteQueue } from '../storage/files.ts';
import { deleteTerm } from '../taxonomies/taxonomy-changes.ts';
import { findTerms, listTaxonomies, type Term } from '../taxonomies/taxonomies.ts';
import { begin, refusalOf, type AfterContext } from './after.ts';
import type { ImportUndo, UndoGroup, UndoPlan, UndoReview } from './import-types.ts';
import { closeJournal, type JournalItem } from './journal.ts';
import { draftsIn, journalOf } from './report.ts';
import { accessNow, Halt, ImportRefusedError, isDiskFailure, reasonOf } from './work.ts';

const logError = errorLog('Import');

export type UndoContext = Pick<
	AfterContext,
	'project' | 'auth' | 'access' | 'userId' | 'collections' | 'stored'
>;

/** All that the import made has to be in the rights of the person, as when it was made. */
export function mayUndo(
	access: Access,
	collections: readonly Collection[],
	locale: string,
	items: readonly JournalItem[],
): boolean {
	const has = (name: 'redirect' | 'term' | 'menu') => items.some((item) => name in item);
	return (
		canSection(access, 'import', 'manage') &&
		collections.every(({ handle }) => can(access, 'delete', handle, locale)) &&
		(!has('redirect') || canSeo(access, 'redirects')) &&
		(!has('term') || canSection(access, 'taxonomies', 'manage')) &&
		(!has('menu') || canSection(access, 'navigation', 'manage')) &&
		(newFiles(items).size === 0 || canSection(access, 'assets', 'manage'))
	);
}

const newFiles = (items: readonly JournalItem[]) =>
	new Set(items.flatMap((item) => ('file' in item && item.new ? [item.asset] : [])));

interface MadeEntry {
	entry: string;
	collection: string;
	key: string;
	/** `edited`: also one that was published and taken off the site. */
	state: 'untouched' | 'edited' | 'published';
	/** In all languages. */
	seen: Record<string, SeenVersions>;
}
/** What the import made and what is still there. */
interface Made {
	entries: MadeEntry[];
	files: Asset[];
	terms: { id: string; term: Term; isUntouched: boolean }[];
	menus: { handle: string; isUntouched: boolean }[];
	/** `entry`: where it leads, while nobody has changed it. Undefined: that entry is gone. */
	redirects: { redirect: Redirect; isUntouched: boolean; entry: string | undefined }[];
	/** Collections and taxonomies. The CMS does not delete them with the import. */
	structure: UndoGroup[];
	/** Files and terms by who refers to them. */
	uses: Uses[];
	titles: Map<string, string>;
}
interface Uses {
	owner: string;
	files: Set<string>;
	terms: Set<string>;
}

/** One pass over the whole site: one for each file would take minutes after a big import. */
async function usesOf(root: string): Promise<Uses[]> {
	const found = new Map<string, Uses>();
	for await (const { collection, key, value } of findReferences(root, () => true)) {
		const [files, terms] = [assetIdsIn(value), termIdsIn(value)];
		if (files.size === 0 && terms.size === 0) continue;
		const owner = entryId(collection, key);
		const own = found.get(owner) ?? { owner, files: new Set(), terms: new Set() };
		for (const id of files) own.files.add(id);
		for (const id of terms) own.terms.add(id);
		found.set(owner, own);
	}
	return [...found.values()];
}

const seenOf = ({ live, draft }: Entry): SeenVersions => ({
	live: live?.version,
	draft: draft?.version,
});

async function readMenus(root: string, items: readonly JournalItem[]): Promise<Made['menus']> {
	const versions = new Map(
		items.flatMap((item) => ('menu' in item ? [[item.menu, item.version] as const] : [])),
	);
	const menus: Made['menus'] = [];
	for (const [handle, version] of versions) {
		if (!(await readSet(root, MENUS_KIND, handle))) continue;
		const all = await listVersions(root, MENUS_KIND, handle, undefined, { all: true });
		const [only] = all.values();
		const isUntouched =
			version !== undefined && all.size === 1 && !only!.live && only!.draft?.version === version;
		menus.push({ handle, isUntouched });
	}
	return menus;
}

async function readMade(
	{ project, auth, stored }: Omit<UndoContext, 'access'>,
	items: readonly JournalItem[],
): Promise<Made> {
	const { root } = project;
	const { locale } = stored;
	const drafts = draftsIn(items);
	const versions = new Map<string, Entry[]>();
	const handles = new Set([...drafts.keys()].map((entry) => entry.split('/')[0]!));
	for (const handle of handles) {
		// Also languages that are deleted from the settings: their files go along with the entry.
		const refs = (await listRefs(root, handle, undefined, { all: true })).filter(({ key }) =>
			drafts.has(entryId(handle, key)),
		);
		for (const entry of await loadEntries(root, refs)) {
			const id = entryId(handle, entry.key);
			versions.set(id, [...(versions.get(id) ?? []), entry]);
		}
	}
	const entries = [...versions].map(([entry, all]): MadeEntry => {
		const { collection, key } = all[0]!;
		const [only] = all;
		const isUntouched =
			all.length === 1 &&
			only!.locale === locale &&
			only!.draft !== undefined &&
			only!.draft.version === drafts.get(entry)!.version &&
			!auth.copies.isKept({ collection, key, locale });
		const state = all.some(({ live }) => live) ? 'published' : isUntouched ? 'untouched' : 'edited';
		const seen = Object.fromEntries(all.map((one) => [one.locale, seenOf(one)]));
		return { entry, collection, key, state, seen };
	});

	const termVersions = new Map(
		items.flatMap((item) => ('term' in item ? [[item.term, item.version] as const] : [])),
	);
	const terms = [...(await findTerms(root, new Set(termVersions.keys())))].map(([id, term]) => ({
		id,
		term,
		// A journal of an older version of the CMS does not say how the term was: then it stays.
		isUntouched: termVersions.get(id) === term.version,
	}));

	const from = new Set(items.flatMap((item) => ('redirect' in item ? [item.redirect] : [])));
	const redirects = (await readRedirects(root))
		// One that the CMS has made since is not of the import.
		.filter((redirect) => from.has(redirect.from) && redirect.source !== 'automatic')
		.map((redirect) => {
			const to = redirect.to && 'entry' in redirect.to ? redirect.to.entry : undefined;
			const entry = to !== undefined && versions.has(to) ? to : undefined;
			return { redirect, entry, isUntouched: redirect.source === 'import' };
		});

	const collections = await listCollections(root);
	const taxonomies = await listTaxonomies(root);
	const structure = items.flatMap((item): UndoGroup[] => {
		const [kind, own] =
			'collection' in item
				? (['collection', collections.find(({ handle }) => handle === item.collection)] as const)
				: 'taxonomy' in item
					? (['taxonomy', taxonomies.find(({ handle }) => handle === item.taxonomy)] as const)
					: [];
		return kind && own ? [{ kind, title: own.title, go: 0, stay: 1 }] : [];
	});
	return {
		entries,
		files: [...(await findAssets(root, newFiles(items))).values()],
		terms,
		menus: await readMenus(root, items),
		redirects,
		structure,
		uses: await usesOf(root),
		titles: new Map([
			...collections.map(({ handle, title }) => [`collection/${handle}`, title] as const),
			...taxonomies.map(({ handle, title }) => [`taxonomy/${handle}`, title] as const),
		]),
	};
}

interface Going extends Pick<Made, 'entries' | 'files' | 'terms' | 'menus' | 'redirects'> {
	plan: UndoPlan;
}

/** `withEdited`: also drafts that people have changed. What is or was public never goes. */
function planOf(made: Made, withEdited: boolean): Going {
	const entries = made.entries.filter(
		({ state }) => state === 'untouched' || (withEdited && state === 'edited'),
	);
	const menus = made.menus.filter(({ isUntouched }) => isUntouched);
	const owners = new Set([
		...entries.map(({ entry }) => entry),
		...menus.map(({ handle }) => entryId(`@${MENUS_KIND.area}`, handle)),
	]);
	const staying = made.uses.filter(({ owner }) => !owners.has(owner));
	const isUsed = (kind: 'files' | 'terms', id: string) => staying.some((one) => one[kind].has(id));
	const files = made.files.filter(({ id }) => !isUsed('files', id));
	const terms = made.terms.filter(({ id, isUntouched }) => isUntouched && !isUsed('terms', id));
	const redirects = made.redirects.filter(
		({ isUntouched, entry }) => isUntouched && (entry === undefined || owners.has(entry)),
	);

	const groupOf = (
		kind: UndoGroup['kind'],
		all: readonly unknown[],
		going: readonly unknown[],
		title?: string,
	): UndoGroup[] =>
		all.length > 0
			? [{ kind, ...(title && { title }), go: going.length, stay: all.length - going.length }]
			: [];
	const isOf = (taxonomy: string) => (one: Made['terms'][number]) => one.term.taxonomy === taxonomy;
	const groups = [
		...groupOf('entries', made.entries, entries),
		...groupOf('files', made.files, files),
		...[...new Set(made.terms.map(({ term }) => term.taxonomy))].flatMap((taxonomy) =>
			groupOf(
				'terms',
				made.terms.filter(isOf(taxonomy)),
				terms.filter(isOf(taxonomy)),
				made.titles.get(`taxonomy/${taxonomy}`) ?? taxonomy,
			),
		),
		...groupOf('menus', made.menus, menus),
		...made.structure,
	];
	const counts = {
		groups,
		redirects: { go: redirects.length, stay: made.redirects.length - redirects.length },
	};
	const names = [
		entries.map(({ entry, seen }) => [entry, seen]),
		files.map(({ id }) => id),
		terms.map(({ id }) => id),
		menus.map(({ handle }) => handle),
		redirects.map(({ redirect }) => redirect.from),
	];
	const seen = hashOf(JSON.stringify([withEdited, counts, names]));
	return { entries, files, terms, menus, redirects, plan: { ...counts, seen } };
}

/** What the person agrees to. */
export async function reviewUndo(context: Omit<UndoContext, 'access'>): Promise<UndoReview> {
	const made = await readMade(context, await journalOf(context.project.root, context.stored.id));
	return {
		edited: made.entries.filter(({ state }) => state === 'edited').length,
		untouched: planOf(made, false).plan,
		all: planOf(made, true).plan,
	};
}

/** So many files are deleted between two looks at what the site uses. */
const FILES_AT_ONCE = 20;

/** For people. Undefined when it is not about this thing only. */
const messageOf = (error: unknown): string | undefined =>
	error instanceof NotAllowedError
		? error.message
		: error instanceof KeyTakenError
			? 'Deleted has an entry with the same name'
			: refusalOf(error);

/**
 * Takes back what the import made and nobody has touched. `seen` is of the plan that the person
 * agreed to: with another one they have to look again. What cannot go stays, and the undo can be
 * started once more.
 */
export function startUndo(context: UndoContext, withEdited: boolean, seen: string): Promise<void> {
	const { project, auth, userId, stored, collections } = context;
	const { root, config } = project;
	const { id, locale } = stored;
	return begin(context, 'undo', async (active, run) => {
		const items = await journalOf(root, id);
		const made = await readMade(context, items);
		const going = planOf(made, withEdited);
		if (going.plan.seen !== seen) {
			throw new ImportRefusedError(
				'Something changed after you opened this. Look at the numbers again.',
			);
		}
		const { entries, menus, redirects, files, terms } = going;
		const total = [entries, menus, redirects, files, terms].reduce(
			(sum, { length }) => sum + length,
			0,
		);
		if (total === 0 && !run.undo) {
			throw new ImportRefusedError('All that the import made stays, so there is nothing to undo.');
		}
		const progress = (active.progress = { done: 0, total });
		const nothing = { entries: 0, files: 0, terms: 0, menus: 0, redirects: 0 };
		const moved = { ...nothing, ...run.undo?.moved };
		const undo: ImportUndo = {
			at: new Date().toISOString(),
			moved,
			stay: { entries: [], groups: [], redirects: 0 },
			failed: [],
			// Read only if the server stops before the end.
			reason: 'The server was restarted.',
		};
		auth.imports.saveRun(id, { ...run, undo });

		/** Runs before each step. Returns the rights of the person now. */
		const guard = async (): Promise<Access> => {
			if (active.stop.signal.aborted) throw new Halt();
			const access = await accessNow(root, auth, userId);
			if (!mayUndo(access, collections, locale, items)) {
				throw new Halt('The role no longer allows this.');
			}
			return access;
		};
		/** Something that is not an entry. It must not stop the rest. */
		let broken = 0;
		const attempt = async (work: () => Promise<void>) => {
			try {
				await work();
			} catch (error) {
				if (isDiskFailure(error)) throw error;
				logError(error);
				broken++;
			}
			progress.done++;
		};

		const removeEntry = async ({ collection, key, state, seen }: MadeEntry) => {
			const access = await guard();
			const ref: EntryRef = { collection, key, locale };
			const [open] = auth.copies.peopleOn(ref);
			if (open) return `${open.client.user.name} has it open now`;
			if (state === 'untouched' && auth.copies.isKept(ref)) return 'It has unsaved changes';
			const mayDelete = deleteGuard(access, collection);
			await deleteEntry(project, ref, seen, userId, (locales, live = []) => {
				mayDelete(locales, live);
				if (live.length > 0) {
					throw new NotAllowedError('Published pages inside it would get new addresses');
				}
			});
			for (const site of config.sites) forgetEntry(auth, { ...ref, locale: site.locale });
			return undefined;
		};
		const removeMenu = (handle: string, access: Access) =>
			inWriteQueue(async () => {
				const now = (await readMenus(root, items)).find((one) => one.handle === handle);
				const set = now?.isUntouched && (await readSet(root, MENUS_KIND, handle));
				if (!set) return;
				const impact = await reviewDeletion(project, access, MENUS_KIND, set);
				await deleteSet(project, access, MENUS_KIND, handle, userId, impact.seen);
				moved.menus++;
			});

		const removeAll = async () => {
			// What is inside goes first: otherwise it would move to the top level in between.
			const { tree } = await readTree(root);
			const depthOf = ({ collection, key }: MadeEntry) =>
				collection === PAGES ? ancestorsOf(tree, key).length : 0;
			for (const one of entries.toSorted((a, b) => depthOf(b) - depthOf(a))) {
				let message: string | undefined;
				try {
					message = await removeEntry(one);
				} catch (error) {
					if (error instanceof Halt || isDiskFailure(error)) throw error;
					message = messageOf(error);
					if (!message) logError(error);
					message ??= 'Something went wrong on the server';
				}
				if (message) undo.failed.push({ entry: one.entry, message });
				else moved.entries++;
				progress.done++;
			}
			for (const { handle } of menus) {
				const access = await guard();
				await attempt(() => removeMenu(handle, access));
			}
			if (redirects.length > 0) {
				await guard();
				const stays = new Set(undo.failed.map(({ entry }) => entry));
				const gone = redirects.filter(({ entry }) => entry === undefined || !stays.has(entry));
				moved.redirects += await deleteRedirects(
					root,
					gone.map(({ redirect }) => redirect),
				);
				progress.done += redirects.length;
			}
			for (let start = 0; start < files.length; start += FILES_AT_ONCE) {
				await guard();
				const part = files.slice(start, start + FILES_AT_ONCE);
				await inWriteQueue(async () => {
					const uses = await usesOf(root);
					const now = await findAssets(root, new Set(part.map((one) => one.id)));
					for (const { id: file } of part) {
						await attempt(async () => {
							const asset = now.get(file);
							if (!asset || uses.some((one) => one.files.has(file))) return;
							await deleteAsset(root, asset.container, file, userId, async () => undefined);
							moved.files++;
						});
					}
				});
			}
			if (terms.length === 0) return;
			await guard();
			await inWriteQueue(async () => {
				const uses = await usesOf(root);
				const now = await findTerms(root, new Set(terms.map((one) => one.id)));
				for (const { id: name, term } of terms) {
					await attempt(async () => {
						const current = now.get(name);
						const isUsed = uses.some((one) => one.terms.has(name));
						if (isUsed || current?.version !== term.version) return;
						const { taxonomy, key } = term;
						await deleteTerm(project, taxonomy, key, userId, undefined, async () => undefined);
						moved.terms++;
					});
				}
			});
		};

		return async () => {
			undo.reason = undefined;
			try {
				await removeAll();
				if (broken > 0)
					undo.reason = 'Some of it could not be deleted. The server log has the details.';
			} catch (error) {
				if (!(error instanceof Halt)) logError(error);
				undo.reason = reasonOf(error) ?? 'It was stopped.';
			}
			// What stays is published or edited by hand from now on, also after a stopped import.
			await closeJournal(root, id).catch(logError);
			try {
				const left = await readMade(context, items);
				const { plan } = planOf(left, false);
				const failed = new Set(undo.failed.map(({ entry }) => entry));
				const stays = left.entries.filter(({ entry }) => !failed.has(entry));
				undo.stay = {
					entries: [...Map.groupBy(stays, ({ collection }) => collection)].map(([handle, own]) => {
						const published = own.filter(({ state }) => state === 'published').length;
						const title = left.titles.get(`collection/${handle}`) ?? handle;
						return { handle, title, published, edited: own.length - published };
					}),
					groups: plan.groups.flatMap(({ kind, title, go, stay }) =>
						kind === 'entries' ? [] : [{ kind, ...(title && { title }), amount: go + stay }],
					),
					redirects: left.redirects.length,
				};
			} catch (error) {
				logError(error);
			}
			undo.at = new Date().toISOString();
			const isWhole = undo.reason === undefined && undo.failed.length === 0;
			auth.imports.saveRun(id, { ...run, state: isWhole ? 'undone' : run.state, undo });
			const who = auth.account(userId)?.name ?? 'A deleted user';
			const amount = [
				`${moved.entries} entries`,
				`${moved.files} files`,
				`${moved.terms} terms`,
				`${moved.menus} menus`,
				`${moved.redirects} redirects`,
			].join(', ');
			const end = isWhole ? 'Import undone' : 'The undo is not finished';
			const message = `${end} by ${who}. Deleted: ${amount}${undo.reason ? `. ${undo.reason}` : ''}`;
			auth.imports.log(id, 'undo', isWhole ? 'info' : 'warning', message);
		};
	});
}
