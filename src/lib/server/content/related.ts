import type { AccountSource, Access } from '../access/access-types.ts';
import { PAGES } from '../../admin-path.ts';
import { isSource, itemSourcesIn, SEARCH_LIST } from '../../bindings.ts';
import { isValues } from '../../structure.ts';
import { entryId, userIds } from '../../relations.ts';
import { can, canSection, canTeam } from '../access/access.ts';
import type { Auth } from '../access/auth.ts';
import { listTaxonomies } from '../taxonomies/taxonomies.ts';
import { readOrSkip } from '../storage/files.ts';
import { allFields, andComponents, readBlueprint } from '../blueprints/blueprint-read.ts';
import { collectionsIn, entryIdsIn, formIdsIn } from '../blueprints/references-in.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import { listCollections } from '../storage/collections.ts';
import { listRefs, listShownEntries, loadEntries, loadShownEntry, titleOf } from './entry-files.ts';
import type { Entry, Project } from './entry-types.ts';
import { listForms } from '../forms/forms.ts';
import { listSets } from '../globals/globals.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { sectionChoices } from '../templates/templates.ts';
import type {
	CollectionChoice,
	EntryChoices,
	EntryName,
	FormName,
	PersonName,
	RelatedChoices,
} from './related-types.ts';

type Accounts = AccountSource;
type AllAccounts = Pick<Auth, 'account' | 'users'>;

/** The best locale for a name: the one of the form, then the origin, then any. */
function pick(entries: Entry[], locale: string, locales: string[]): Entry | undefined {
	return [locale, ...locales]
		.map((wanted) => entries.find((entry) => entry.locale === wanted))
		.find((entry) => entry !== undefined);
}

/** By id. With `keys` only those entries are read, not the whole collection. */
async function readNames(
	project: Project,
	access: Access,
	locale: string,
	collections: ReadonlySet<string>,
	keys?: ReadonlySet<string>,
): Promise<Map<string, EntryName>> {
	const locales = project.config.sites.map((site) => site.locale);
	const names = new Map<string, EntryName>();
	for (const { handle, title } of await listCollections(project.root)) {
		if (!collections.has(handle)) continue;
		const read = keys
			? await loadEntries(
					project.root,
					(await listRefs(project.root, handle)).filter(({ key }) => keys.has(`${handle}/${key}`)),
					loadShownEntry,
				)
			: await listShownEntries(project.root, handle);
		for (const [key, entries] of Map.groupBy(read, ({ key }) => key)) {
			const visible = entries.filter((entry) => can(access, 'view', handle, entry.locale));
			const shown = pick(visible, locale, locales);
			const id = entryId(handle, key);
			names.set(id, { id, title: shown && titleOf(shown), collection: title });
		}
	}
	return names;
}

const readByIds = (project: Project, access: Access, locale: string, ids: ReadonlySet<string>) =>
	readNames(project, access, locale, new Set([...ids].map((id) => id.split('/')[0]!)), ids);

/** Those that the person may see, by title. */
const titled = (names: Iterable<EntryName>, locale: string): EntryName[] =>
	[...names]
		.filter(({ title }) => title !== undefined)
		.sort((a, b) => a.title!.localeCompare(b.title!, locale));

/** So many choices go in one answer. The rest are found by typing. */
export const MOST_CHOICES = 20;

/** The handles of the collections whose entries a link can lead to. */
async function linkable(root: string, targets: readonly string[] | undefined) {
	return (await listCollections(root))
		.filter(({ handle, route }) => {
			const kind = handle === PAGES ? 'page' : 'entry';
			// A link needs an address, so only collections that have one.
			return route && (targets?.includes(kind) ?? true);
		})
		.map(({ handle }) => handle);
}

/**
 * What a field that chooses entries finds. `id`: entries that came into the form after it was
 * opened. Otherwise `collection` and `link` (`page` or `entry`) say where to look for `search`.
 */
export async function findEntries(
	project: Project,
	access: Access,
	locale: string,
	query: URLSearchParams,
): Promise<EntryChoices> {
	const ids = new Set(query.getAll('id'));
	if (ids.size > 0) {
		const names = await readByIds(project, access, locale, ids);
		return { entries: titled(names.values(), locale), more: false };
	}
	const links = query.getAll('link');
	const collections = new Set([
		...query.getAll('collection'),
		...(links.length > 0 ? await linkable(project.root, links) : []),
	]);
	const search = (query.get('search') ?? '').trim().toLowerCase();
	const names = await readNames(project, access, locale, collections);
	const found = titled(names.values(), locale).filter(({ title, collection }) =>
		`${title}\n${collection}`.toLowerCase().includes(search),
	);
	return { entries: found.slice(0, MOST_CHOICES), more: found.length > MOST_CHOICES };
}

/** Names of the entries and people in `data`. An entry that is gone is not here. */
export async function namesIn(
	project: Project,
	access: Access,
	accounts: Accounts,
	data: unknown[],
	locale: string,
): Promise<{ entries: EntryName[]; people: PersonName[] }> {
	const ids = entryIdsIn(data);
	const names = await readByIds(project, access, locale, ids);
	const people = new Set(data.flatMap(peopleIn));
	return {
		entries: [...ids].flatMap((id) => names.get(id) ?? []),
		people: [...people].map((id) => ({ id, name: accounts.account(id)?.name })),
	};
}

/** At any depth. */
const peopleIn = (data: unknown): string[] =>
	typeof data === 'object' && data !== null
		? [...userIds(data), ...Object.values(data).flatMap(peopleIn)]
		: [];

/** Nothing without the right to Forms. */
export const formNames = async (root: string, access: Access): Promise<FormName[]> =>
	canSection(access, 'forms', 'view')
		? (await listForms(root)).map(({ id, title }) => ({ id, title }))
		: [];

/** Collections whose entries the person may choose for a list, in any language. Pages are a tree. */
export async function listable({ root, config }: Project, access: Access) {
	return (await listCollections(root)).filter(
		({ handle }) =>
			handle !== PAGES && config.sites.some(({ locale }) => can(access, 'view', handle, locale)),
	);
}

async function collectionChoices(project: Project, access: Access): Promise<CollectionChoice[]> {
	const { root } = project;
	const taxonomies = canSection(access, 'taxonomies', 'view')
		? await listTaxonomies(root, readOrSkip)
		: [];
	return Promise.all(
		(await listable(project, access)).map(async (collection) => {
			const { handle, title } = collection;
			const used = new Set(
				allFields((await readBlueprint(root, collection)).fields).flatMap((field) =>
					field.type === 'taxonomy' ? [field.taxonomy] : [],
				),
			);
			return {
				handle,
				title,
				taxonomies: taxonomies
					.filter((one) => used.has(one.handle))
					.map(({ handle, title }) => ({ handle, title })),
			};
		}),
	);
}

export async function relatedChoices(
	project: Project,
	access: Access,
	accounts: AllAccounts,
	blueprint: Blueprint,
	locale: string,
	userId: string,
): Promise<RelatedChoices> {
	const fields = allFields(andComponents(blueprint.fields));
	// Link fields find their targets by typing only.
	const wanted = new Set(
		fields.flatMap((field) => (field.type === 'entries' ? field.collections : [])),
	);
	const names = await readNames(project, access, locale, wanted);
	// The first ones of each collection, so that every field has some.
	const first = Map.groupBy(titled(names.values(), locale), ({ id }) => id.split('/')[0]!);
	const hasPeople = fields.some(({ type }) => type === 'users');
	const seesPeople = canTeam(access, 'users', 'view');
	return {
		entryChoices: titled(
			[...first.values()].flatMap((entries) => entries.slice(0, MOST_CHOICES)),
			locale,
		),
		peopleChoices: !hasPeople
			? []
			: seesPeople
				? accounts
						.users()
						.filter(({ disabled }) => !disabled)
						.map(({ id, name }) => ({ id, name }))
				: [{ id: userId, name: accounts.account(userId)?.name }],
		menuChoices:
			fields.some(({ type }) => type === 'menu') && canSection(access, 'navigation', 'view')
				? (await listSets(project.root, MENUS_KIND)).map(({ handle, title }) => ({ handle, title }))
				: [],
		formChoices: !canSection(access, 'forms', 'view')
			? undefined
			: fields.some(({ type }) => type === 'forms')
				? await formNames(project.root, access)
				: [],
		collectionChoices: fields.some(({ type }) => type === 'collection')
			? await collectionChoices(project, access)
			: [],
		sectionChoices: blueprint.fields.some(({ type }) => type === 'visual_editor')
			? await sectionChoices(project.root)
			: [],
	};
}

/**
 * Why `changes` cannot be saved. Without this a guessed name would show the title of a hidden entry
 * or the name of a person. What is already in the entry can stay or come back.
 */
export async function relatedProblem(
	project: Project,
	access: Access,
	accounts: Accounts,
	userId: string,
	changes: Record<string, unknown>[],
	seen: () => Promise<unknown[]>,
): Promise<string | undefined> {
	const entries = entryIdsIn(changes);
	const people = new Set(changes.flatMap(peopleIn));
	const forms = formIdsIn(changes);
	const collections = collectionsIn(changes);
	if ([entries, people, forms, collections].every(({ size }) => size === 0)) return undefined;
	const before = await seen();
	const knownForms = formIdsIn(before);
	const addedForms = [...forms].filter((id) => !knownForms.has(id));
	if (addedForms.length > 0) {
		const choices = new Set((await formNames(project.root, access)).map(({ id }) => id));
		if (!addedForms.every((id) => choices.has(id))) {
			return 'One of the chosen forms does not exist or is closed to your role.';
		}
	}
	const knownCollections = collectionsIn(before);
	const addedCollections = [...collections].filter((handle) => !knownCollections.has(handle));
	if (addedCollections.length > 0) {
		const choices = new Set((await listable(project, access)).map(({ handle }) => handle));
		if (!addedCollections.every((handle) => choices.has(handle))) {
			return 'One of the chosen collections does not exist or is closed to your role.';
		}
	}
	const knownEntries = entryIdsIn(before);
	const knownPeople = new Set(before.flat().flatMap(peopleIn));
	const added = [...entries].filter((id) => !knownEntries.has(id));
	const { entries: names } = await namesIn(
		project,
		access,
		accounts,
		added.map((entry) => ({ added: [{ entry }] })),
		'',
	);
	if (names.filter(({ title }) => title !== undefined).length < added.length) {
		return 'One of the chosen entries does not exist or is closed to your role.';
	}
	const mayChoose = (id: string) =>
		id === userId || (canTeam(access, 'users', 'view') && accounts.account(id)?.disabled === false);
	return [...people].every((id) => knownPeople.has(id) || mayChoose(id))
		? undefined
		: 'One of the chosen people does not exist or is closed to your role.';
}

/** Sources of properties at any depth: `<set>/<field>` of global sets, and ids of files. */
function sourcesIn(
	data: unknown,
	found = { globals: new Set<string>(), files: new Set<string>() },
) {
	if (typeof data !== 'object' || data === null) return found;
	for (const [name, value] of Object.entries(data)) {
		if (name === 'bind' && isValues(value)) {
			for (const source of Object.values(value)) {
				if (!isSource(source)) continue;
				if ('global' in source) found.globals.add(`${source.global}/${source.field}`);
				if ('file' in source) found.files.add(source.file[0].asset);
			}
		}
		sourcesIn(value, found);
	}
	return found;
}
/**
 * Why the bindings in `changes` cannot be saved. The page would show the value of a source, so a
 * person who may not open it could read it there. A source that is in place already can stay.
 */
export async function sourceProblem(
	project: Project,
	access: Access,
	changes: unknown,
	known: unknown,
): Promise<string | undefined> {
	const sent = sourcesIn(changes);
	const before = sourcesIn(known);
	const isNew = (ids: Set<string>, seen: Set<string>) => [...ids].some((id) => !seen.has(id));
	const isClosed =
		(isNew(sent.globals, before.globals) && !canSection(access, 'globals', 'view')) ||
		(isNew(sent.files, before.files) && !canSection(access, 'assets', 'view'));
	if (isClosed) return CLOSED_SOURCE;
	return (await itemRule(project, access, known))(changes);
}

const CLOSED_SOURCE = 'One of the chosen sources is closed to your role.';
/**
 * The same for fields of the entries in lists. The list around an element says what the source is, so
 * moving an element can change it too, and a shared copy is checked after every edit.
 */
export async function itemRule(project: Project, access: Access, known: unknown) {
	// What visitors find is open to everybody.
	const open = new Set([
		SEARCH_LIST,
		...(await listable(project, access)).map(({ handle }) => handle),
	]);
	const before = itemSourcesIn(known);
	return (after: unknown, now?: unknown): string | undefined => {
		const present = itemSourcesIn(now);
		return [...itemSourcesIn(after)].some(
			(one) => !before.has(one) && !present.has(one) && !open.has(one.split('/')[0]!),
		)
			? CLOSED_SOURCE
			: undefined;
	};
}
