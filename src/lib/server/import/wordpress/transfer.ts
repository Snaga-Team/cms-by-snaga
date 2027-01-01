import { PAGES } from '../../../admin-path.ts';
import { fitsField, proposeFields, proposeTarget } from '../../../wordpress-choice.ts';
import { can, canSection, canSeo } from '../../access/access.ts';
import type { Access } from '../../access/access-types.ts';
import type { ApiContext } from '../../api-context.ts';
import type { Field } from '../../blueprints/blueprint-schema.ts';
import type { Project } from '../../content/entry-types.ts';
import { findDates } from '../../settings/branding.ts';
import { listCollections } from '../../storage/collections.ts';
import { hashOf } from '../../storage/files.ts';
import { listTaxonomies } from '../../taxonomies/taxonomies.ts';
import { checkCandidates, siteWords, type Candidate } from '../check.ts';
import { ImportFileError } from '../csv-read.ts';
import type { ImportPlan } from '../import-types.ts';
import { readJournals } from '../journal.ts';
import type { CheckResult, StoredImport } from '../imports.ts';
import type { ImportPart, ImportSource, Prepared } from '../run.ts';
import type { NewCollection, NewTaxonomy } from '../structure.ts';
import { openTarget, type Target } from '../template.ts';
import { ImportRefusedError } from '../work.ts';
import { candidateOf, createTermMaker, type CandidateContext } from './candidates.ts';
import { createTaxonomyPlan, planCollection, type Made } from './new-types.ts';
import { openEntry, plainText, readEntries, readIndex, type Files } from './old-entries.ts';
import type { WpImports } from './wordpress-imports.ts';
import type { WpChoice, WpReview, WpSource, WpTarget } from './wordpress-types.ts';
import type { WxrHead, WxrItem } from './wxr-read.ts';
import { menuRefusal } from '../menus.ts';
import { menusOf, sizeOf, type MenuPlan } from './menus.ts';

/** As many as a table can have. */
const MOST_ENTRIES = 10_000;
/** All of them are in memory at once. */
const MOST_LETTERS = 50_000_000;

type Scope = Pick<ApiContext, 'project' | 'access' | 'userId'>;

/** Also the Visual Editor, which has no place in a table. */
function fieldsOf({ project, blueprint, fields, collection, locale }: Target, access: Access) {
	const isOrigin = project.config.sites[0]!.locale === locale;
	const pages = blueprint.fields.filter(
		({ type, visibility }) =>
			type === 'visual_editor' && visibility !== 'readonly' && visibility !== 'hidden',
	);
	const mayDesign = isOrigin && can(access, 'design', collection.handle, locale);
	return mayDesign ? [...fields, ...pages] : fields;
}

/**
 * Collections that the person may fill in the language. Pages are the tree of the site, so they are
 * there only when the export has pages.
 */
export async function listTargets(
	{ project, access }: Omit<Scope, 'userId'>,
	locale: string,
	{ pages = false }: { pages?: boolean } = {},
): Promise<WpTarget[]> {
	const targets: WpTarget[] = [];
	for (const collection of await listCollections(project.root)) {
		const { handle, title } = collection;
		if (handle === PAGES && !pages) continue;
		if (!can(access, 'create', handle, locale)) continue;
		const target = await openTarget(project, access, collection, locale);
		const fields = fieldsOf(target, access)
			.filter((field) => !['title', 'slug'].includes(field.handle))
			.flatMap(({ handle, label, type, required }) =>
				type === 'unsupported' ? [] : [{ handle, label, type, required }],
			);
		targets.push({ handle, title, fields });
	}
	return targets;
}

/** Types with nothing to move are not there. */
export const movable = ({ types }: WpReview) =>
	types.filter(({ whole, noted }) => whole + noted > 0);

export function proposeChoice(review: WpReview, targets: readonly WpTarget[]): WpChoice {
	const types: WpChoice['types'] = {};
	for (const type of movable(review)) {
		const target = proposeTarget(type, targets);
		if (!target) continue;
		types[type.name] = {
			collection: target.handle,
			fields: proposeFields(type.sources, target.fields),
		};
	}
	return { types, without: [] };
}

const CHANGED = 'The choice does not fit the site any more. Open it and choose again.';

/** The field of each source that moves. A field takes one source. */
function fieldsIn(
	target: Target,
	access: Access,
	sources: readonly WpSource[],
	fields: Readonly<Record<string, string>>,
): Map<string, Field> {
	const free = new Map(fieldsOf(target, access).map((field) => [field.handle, field]));
	for (const taken of ['title', 'slug']) free.delete(taken);
	const map = new Map<string, Field>();
	for (const { id, kind } of sources) {
		if (!Object.hasOwn(fields, id)) continue;
		const field = free.get(fields[id]!);
		if (!field || !fitsField(kind, field)) throw new ImportFileError(CHANGED);
		free.delete(field.handle);
		map.set(id, field);
	}
	return map;
}

interface OpenTarget {
	target: Target;
	types: Map<string, Map<string, Field>>;
	/** The collection is not on the site yet. */
	isNew: boolean;
	/** What has to be there for the entries. Also things that this import has made already. */
	made: { taxonomies: NewTaxonomy[]; collection: NewCollection } | undefined;
}

/** What the import created before it was stopped, as far as it is still there. */
async function madeBefore(project: Project, importId: string | undefined): Promise<Made> {
	const own = (await readJournals(project.root)).find(({ id }) => id === importId)?.items ?? [];
	const collections = new Set((await listCollections(project.root)).map(({ handle }) => handle));
	const taxonomies = new Set((await listTaxonomies(project.root)).map(({ handle }) => handle));
	const begun = own.flatMap((one) => ('collection' in one ? [one.collection] : []));
	return {
		collections: new Set(begun.filter((handle) => collections.has(handle))),
		begun: new Set(begun),
		taxonomies: new Set(
			own.flatMap((one) =>
				'taxonomy' in one && taxonomies.has(one.taxonomy) ? [one.taxonomy] : [],
			),
		),
	};
}

/** By handle of the collection: its target and what goes to which field, by type. */
async function openChoice(
	{ project, access }: Omit<Scope, 'userId'>,
	choice: WpChoice,
	review: WpReview,
	locale: string,
	made: Made,
) {
	const { types } = choice;
	const collections = await listCollections(project.root);
	const taxonomyFor = createTaxonomyPlan({ project, access, locale }, choice, made);
	const open = new Map<string, OpenTarget>();
	for (const { name, sources } of movable(review)) {
		const chosen = Object.hasOwn(types, name) ? types[name] : undefined;
		if (!chosen) continue;
		const { create } = chosen;
		if (create) {
			const scope = { project, access, locale };
			const move = { ...chosen, create };
			const planned = await planCollection(scope, { sources }, move, taxonomyFor, made);
			const { handle } = planned.collection;
			if (open.has(handle)) {
				throw new ImportFileError(`Two types go to the new collection “${handle}”. Rename one.`);
			}
			const isNew = !made.collections.has(handle);
			const collection = isNew
				? planned.collection
				: collections.find((one) => one.handle === handle)!;
			const blueprint = isNew ? planned.blueprint : undefined;
			const target = await openTarget(project, access, collection, locale, blueprint);
			const map = fieldsIn(target, access, sources, Object.fromEntries(planned.handles));
			const { text, taxonomies } = planned;
			open.set(handle, {
				target,
				types: new Map([[name, map]]),
				isNew,
				made: { taxonomies, collection: { collection, text } },
			});
			continue;
		}
		const { collection: handle, fields } = chosen;
		const collection = collections.find((one) => one.handle === handle);
		if (!collection || !can(access, 'create', handle, locale)) {
			throw new ImportFileError(CHANGED);
		}
		const target =
			open.get(handle)?.target ?? (await openTarget(project, access, collection, locale));
		const own = open.get(handle) ?? { target, types: new Map(), isNew: false, made: undefined };
		open.set(handle, own);
		own.types.set(name, fieldsIn(target, access, sources, fields));
	}
	if (open.size === 0) throw new ImportFileError('Choose what to import.');
	return open;
}

/** Reads the export again and says what would become of the chosen entries. Writes nothing. */
export async function prepareWordPress(
	{ project, access, userId }: Scope,
	files: readonly Files[],
	{ choice, review, locale }: { choice: WpChoice; review: WpReview; locale: string },
	importId?: string,
): Promise<Prepared> {
	const made = await madeBefore(project, importId);
	const chosen = await openChoice({ project, access }, choice, review, locale, made);
	const { heads, head, source } = await readIndex(files);
	const { timeZone } = await findDates(project.root);
	const isOrigin = project.config.sites[0]!.locale === locale;
	const terms = createTermMaker(isOrigin && canSection(access, 'taxonomies', 'manage'));
	const authors: WxrHead['authors'] = new Map(heads.flatMap(({ authors }) => [...authors]));
	const contexts = new Map<string, { list: Candidate[]; context: CandidateContext }>();
	const lists = new Map<string, Candidate[]>();
	for (const [handle, { target, types }] of chosen) {
		const list: Candidate[] = [];
		lists.set(handle, list);
		for (const [type, fields] of types) {
			const context: CandidateContext = {
				fields,
				names: target.names,
				hasSlug: target.blueprint.fields.some((field) => field.handle === 'slug'),
				redirects: !target.hasOldUrl ? 'no' : canSeo(access, 'redirects') ? 'yes' : 'denied',
				terms,
				source,
				address: head.address,
				authors,
				timeZone,
			};
			contexts.set(type, { list, context });
		}
	}

	const without = new Set(choice.without);
	let amount = 0;
	let letters = 0;
	/** Items of the menus. They are read with the rest, and kept until the menus are made. */
	const navigation: WxrItem[] = [];
	/** Of all entries, also of those that stay: a line of a menu can have no name of its own. */
	const entryTitles = new Map<string, string>();
	await readEntries(files, {
		other(item) {
			if (item.type === 'nav_menu_item') navigation.push(item);
		},
		entry(item) {
			entryTitles.set(item.id, plainText(item.title));
			const place = contexts.get(item.type);
			if (!place || without.has(item.id)) return;
			const old = openEntry(item, source, { hasCover: place.context.fields.has('picture') });
			if (old.stops.length > 0) return;
			letters += item.content.length;
			if (++amount > MOST_ENTRIES || letters > MOST_LETTERS) {
				const most = MOST_ENTRIES.toLocaleString('en');
				throw new ImportFileError(
					`This is too much for one import. Choose fewer than ${most} entries, or import the types one by one.`,
				);
			}
			place.list.push(candidateOf(item, old, place.context));
		},
	});
	if (amount === 0) throw new ImportFileError('Choose what to import.');

	const parts: ImportPart[] = [];
	const problems: CheckResult['problems'] = [];
	const counts = { rows: 0, ready: 0, errors: 0, skipped: 0, warnings: 0 };
	for (const [handle, { target }] of chosen) {
		const checked = await checkCandidates(target, lists.get(handle)!, userId, {
			importId,
			words: siteWords,
			newTerms: [...terms.made.values()].map(({ id, taxonomy }) => ({
				taxonomy,
				key: id.slice(taxonomy.length + 1),
			})),
			allFields: true,
		});
		for (const name of Object.keys(counts) as (keyof typeof counts)[]) {
			counts[name] += checked.counts[name];
		}
		problems.push(...checked.problems);
		const { ready, schema } = checked;
		const { collection, blueprint } = target;
		parts.push({ collection, fields: blueprint.fields, ready, schema });
	}

	// An empty collection is of no use to anybody.
	const needed = [...chosen].flatMap(([handle, { isNew, made }]) => {
		const part = parts.find(({ collection }) => collection.handle === handle)!;
		return made && part.ready.length > 0 ? [{ ...made, isNew }] : [];
	});
	const taxonomies = new Map(
		needed.flatMap((one) => one.taxonomies.map((own) => [own.handle, own] as const)),
	);
	const structure = {
		taxonomies: [...taxonomies.values()].filter(({ handle }) => !made.taxonomies.has(handle)),
		collections: needed.flatMap(({ isNew, collection }) => (isNew ? [collection] : [])),
	};

	const ready = parts.flatMap((part) => part.ready);
	const used = new Set(
		ready.flatMap(({ data }) =>
			Object.values(data).flatMap((value) =>
				Array.isArray(value) ? value.map((one: { term?: unknown }) => one?.term) : [],
			),
		),
	);
	const newTerms = [...terms.made.values()].filter(({ id }) => used.has(id));
	// Menus are made in the origin language only: their texts are there.
	const own = (await readJournals(project.root)).find(({ id }) => id === importId)?.items ?? [];
	const isMade = (slug: string) =>
		own.some((item) => 'menu' in item && item.menu === slug && item.version !== undefined);
	const places = new Map(
		[...contexts.values()].flatMap(({ context: { fields, names } }) =>
			[...fields].flatMap(([id, field]) =>
				id.startsWith('term:') && field.type === 'taxonomy'
					? [[id.slice('term:'.length), { field, names: names.get(field.handle)! }] as const]
					: [],
			),
		),
	);
	const menuTerms = new Map(
		heads.flatMap(({ terms: old }) =>
			old.map(({ id, taxonomy, slug, name }) => {
				const title = plainText(name);
				const place = places.get(taxonomy);
				const here = place && terms.find(place.field.taxonomy, place.names, { slug, name: title });
				// A term that no entry has is not created, so nothing can point to it.
				const isThere = here !== undefined && (!terms.made.has(here) || used.has(here));
				return [`${taxonomy}/${id}`, { name: title, here: isThere ? here : undefined }] as const;
			}),
		),
	);
	const menus: MenuPlan[] = [];
	for (const menu of isOrigin
		? menusOf(navigation, { site: head.address, titles: entryTitles, terms: menuTerms })
		: []) {
		if (isMade(menu.slug)) continue;
		const refusal = await menuRefusal(project, access, menu.slug, locale);
		if (!refusal) menus.push(menu);
		else {
			const message = `The menu ${menu.title} does not move: ${refusal.message}`;
			problems.push({
				row: 0,
				title: menu.title,
				column: '',
				level: 'warning',
				message,
				fix: refusal.fix,
			});
		}
	}
	const plan: ImportPlan[] = [];
	const add = (thing: ImportPlan['thing'], place: string, amount: number, isNew = false) => {
		if (amount > 0 || isNew) plan.push({ thing, place, amount, ...(isNew && { isNew }) });
	};
	const fresh = new Set(structure.collections.map(({ collection }) => collection.handle));
	for (const { collection, ready } of parts) {
		add('entry', collection.title, ready.length, fresh.has(collection.handle));
	}
	const titles = new Map(
		[...(await listTaxonomies(project.root)), ...structure.taxonomies].map(({ handle, title }) => [
			handle,
			title,
		]),
	);
	const byTaxonomy = Map.groupBy(newTerms, ({ taxonomy }) => taxonomy);
	const created = new Set(structure.taxonomies.map(({ handle }) => handle));
	// A new taxonomy is named also when no entry has a term for it.
	for (const taxonomy of new Set([...created, ...byTaxonomy.keys()])) {
		const amount = byTaxonomy.get(taxonomy)?.length ?? 0;
		add('term', titles.get(taxonomy) ?? taxonomy, amount, created.has(taxonomy));
	}
	const urls = new Set(ready.flatMap(({ downloads }) => Object.values(downloads).flat()));
	add('file', 'Assets', urls.size);
	for (const { title, items } of menus) add('menu', title, sizeOf(items));
	add('redirect', 'Redirects', ready.filter(({ oldUrl }) => oldUrl !== undefined).length);

	const found: CheckResult = {
		counts,
		encoding: '',
		separator: '',
		titles: ready.slice(0, 5).map(({ data }) => String(data.title)),
		problems,
		plan,
		schema: hashOf(parts.map(({ schema }) => schema).join('\n')),
	};
	return { found, parts, structure, terms: newTerms, size: 0, menus };
}

/** Throws `ImportRefusedError` when the export is not there any more. */
export function wordPressSource(
	context: Scope & { auth: { wpImports: WpImports } },
	{ id, locale }: Pick<StoredImport, 'id' | 'locale'>,
	{ export: from, choice }: NonNullable<StoredImport['from']>,
): ImportSource {
	const { wpImports } = context.auth;
	const review = wpImports.get(from) && wpImports.review(from);
	if (!review) {
		throw new ImportRefusedError(
			'The files of the export are deleted. Upload them again: what is already here will be skipped.',
		);
	}
	return {
		kind: 'wordpress',
		isLong: true,
		prepare: () =>
			prepareWordPress(
				context,
				wpImports.open(context.project.root, from),
				{ choice, review, locale },
				id,
			),
	};
}
