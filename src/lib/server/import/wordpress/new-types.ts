import { parse, stringify } from 'yaml';
import type { ZodType } from 'zod';
import { newTypes } from '../../../wordpress-choice.ts';
import { slugify } from '../../../slug.ts';
import { can, canSection } from '../../access/access.ts';
import type { Access } from '../../access/access-types.ts';
import { completeBlueprint } from '../../blueprints/blueprint-read.ts';
import {
	blueprintSchema,
	keptHandles,
	reservedInside,
	type Blueprint,
} from '../../blueprints/blueprint-schema.ts';
import { ANY_CONTAINER } from '../../../asset-types.ts';
import { newCollectionSchema, requireFreeHandle } from '../../content/collection-changes.ts';
import { InvalidFieldsError } from '../../content/entry-errors.ts';
import type { Project } from '../../content/entry-types.ts';
import type { Collection } from '../../storage/collections.ts';
import { newTaxonomySchema } from '../../taxonomies/taxonomies-actions.ts';
import { listTaxonomies } from '../../taxonomies/taxonomies.ts';
import { requireFreeTaxonomy } from '../../taxonomies/taxonomy-changes.ts';
import { OLD_URL } from '../cells.ts';
import { ImportFileError } from '../csv-read.ts';
import type { NewCollection, NewTaxonomy } from '../structure.ts';
import type { WpChoice, WpMove, WpSource, WpTarget, WpType } from './wordpress-types.ts';

type Scope = { project: Project; access: Access; locale: string };

/**
 * Whether the person can make what the entries need. A role names its collections, so only an
 * administrator can fill one that is not there yet. Terms are created in the first language.
 */
export const mayCreate = ({ project, access, locale }: Scope) => ({
	collections:
		access.admin &&
		canSection(access, 'collections', 'manage') &&
		canSection(access, 'blueprints', 'manage'),
	taxonomies:
		canSection(access, 'taxonomies', 'manage') && project.config.sites[0]!.locale === locale,
	fields: canSection(access, 'blueprints', 'manage'),
});

const taken = new Set([...keptHandles, ...reservedInside, OLD_URL, 'title', 'slug']);
/** `author` is kept by the CMS. */
const usual: Record<string, string> = {
	picture: 'image',
	author: 'author_name',
	'term:category': 'categories',
	'term:post_tag': 'tags',
};

/** The same choice always gives the same handles: a stopped import finds its fields by them. */
export function handlesFor(sources: readonly Pick<WpSource, 'id'>[]): Map<string, string> {
	const handles = new Map<string, string>();
	const used = new Set<string>();
	for (const { id } of sources) {
		const plain = slugify(usual[id] ?? id.replace(/^\w+:/, ''))
			.replaceAll('-', '_')
			.replace(/[^a-z0-9_]/g, '')
			.replace(/^_+|_+$/g, '');
		const base = /^[a-z]/.test(plain) ? plain : plain ? `field_${plain}` : 'field';
		const free = taken.has(base) ? `${base}_value` : base;
		let handle = free;
		for (let next = 2; used.has(handle); next++) handle = `${free}_${next}`;
		used.add(handle);
		handles.set(id, handle);
	}
	return handles;
}

/** Fields of the new collection: which source goes to which. */
export function fieldsFor(sources: readonly WpSource[], { fields }: NonNullable<WpMove['create']>) {
	return handlesFor(sources.filter(({ id }) => Object.hasOwn(fields, id)));
}

const labelOf = ({ label, kind }: WpSource) => {
	if (kind !== 'value') return label;
	const words = label.replace(/[-_]+/g, ' ').trim() || label;
	return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What is wrong with a new thing, in one line with its name. */
function refusal(thing: string, handle: string, message: string) {
	return new ImportFileError(`The new ${thing} “${handle}” cannot be created. ${message}.`);
}
function checked<T>(schema: ZodType<T>, thing: string, value: { handle: string }): T {
	const { data, error } = schema.safeParse(value);
	if (error) throw refusal(thing, value.handle, error.issues[0]!.message);
	return data;
}
async function requireFree(thing: string, handle: string, look: () => Promise<void>) {
	try {
		await look();
	} catch (error) {
		if (!(error instanceof InvalidFieldsError)) throw error;
		throw refusal(thing, handle, error.errors[0]!.message.replace(/\.$/, ''));
	}
}

/** What this import made before it was stopped. */
export interface Made {
	collections: ReadonlySet<string>;
	/** Also those where the server stopped before the collection was there. */
	begun: ReadonlySet<string>;
	taxonomies: ReadonlySet<string>;
}

/** New taxonomies by id of the source, each checked when a field asks for it. */
export function createTaxonomyPlan(scope: Scope, { taxonomies = {} }: WpChoice, made: Made) {
	const planned = new Map<string, NewTaxonomy>();
	return async (id: string): Promise<NewTaxonomy> => {
		const known = planned.get(id);
		if (known) return known;
		if (!Object.hasOwn(taxonomies, id)) {
			throw new ImportFileError('Choose a taxonomy for each field with terms.');
		}
		if (!mayCreate(scope).taxonomies) {
			throw new ImportFileError('Your role does not allow to create taxonomies.');
		}
		const { handle, title } = checked(
			newTaxonomySchema.omit({ route: true }),
			'taxonomy',
			taxonomies[id]!,
		);
		if ([...planned.values()].some((one) => one.handle === handle)) {
			throw refusal('taxonomy', handle, 'Another new taxonomy has this handle');
		}
		if (!made.taxonomies.has(handle)) {
			await requireFree('taxonomy', handle, () => requireFreeTaxonomy(scope.project, handle));
		}
		const one = { handle, title };
		planned.set(id, one);
		return one;
	};
}

export interface PlannedCollection extends NewCollection {
	blueprint: Blueprint;
	/** Of its fields, by id of the source. */
	handles: ReadonlyMap<string, string>;
	taxonomies: NewTaxonomy[];
}

/** The collection as it will be. Writes nothing, and throws `ImportFileError`. */
export async function planCollection(
	scope: Scope,
	{ sources }: Pick<WpType, 'sources'>,
	{ collection: wanted, create }: WpMove & { create: NonNullable<WpMove['create']> },
	taxonomyFor: ReturnType<typeof createTaxonomyPlan>,
	made: Made,
): Promise<PlannedCollection> {
	const { project, access, locale } = scope;
	const { title, handle } = checked(newCollectionSchema, 'collection', {
		title: create.title,
		handle: wanted,
	} as { title: string; handle: string });
	if (!mayCreate(scope).collections || !can(access, 'create', handle, locale)) {
		throw new ImportFileError(
			'Only an administrator can import into a new collection: a role gets its collections by name.',
		);
	}
	if (!made.collections.has(handle)) {
		await requireFree('collection', handle, () =>
			requireFreeHandle(project, handle, made.begun.has(handle)),
		);
	}
	const handles = fieldsFor(sources, create);
	const there = new Set((await listTaxonomies(project.root)).map((one) => one.handle));
	const taxonomies: NewTaxonomy[] = [];
	const fields: object[] = [
		{ handle: 'title', type: 'text', required: true },
		// Without a route it is only a text. With one, later, the entries get their old addresses.
		{ handle: 'slug', type: 'text' },
	];
	for (const source of sources) {
		if (!Object.hasOwn(create.fields, source.id)) continue;
		const { type, taxonomy } = create.fields[source.id]!;
		if (!newTypes(source).includes(type)) {
			throw refusal('collection', handle, `${source.label} does not fit its field`);
		}
		const field = { handle: handles.get(source.id)!, type, label: labelOf(source) };
		if (type === 'assets') fields.push({ ...field, container: ANY_CONTAINER, max: 1 });
		else if (type !== 'taxonomy') fields.push(field);
		else if (taxonomy === undefined) {
			const own = await taxonomyFor(source.id);
			taxonomies.push(own);
			fields.push({ ...field, taxonomy: own.handle });
		} else if (there.has(taxonomy)) fields.push({ ...field, taxonomy });
		else throw refusal('collection', handle, `There is no taxonomy “${taxonomy}”`);
	}
	const text = stringify({ title, fields });
	const collection: Collection = { title, blueprint: handle, handle };
	const data = blueprintSchema.parse(parse(text));
	const blueprint = await completeBlueprint(project.root, collection, data);
	return { collection, text, blueprint, handles, taxonomies };
}

/**
 * The choice for the next time: what was made from it is on the site now, so entries go there and
 * nothing is made again.
 */
export function settle(
	choice: WpChoice,
	types: readonly WpType[],
	targets: readonly WpTarget[],
	taxonomies: readonly NewTaxonomy[],
): WpChoice {
	const there = new Set(taxonomies.map(({ handle }) => handle));
	const moves = Object.entries(choice.types).map(([name, move]): [string, WpMove] => {
		const sources = types.find((type) => type.name === name)?.sources ?? [];
		const { collection, create } = move;
		if (!create) return [name, move];
		const target = targets.find(({ handle }) => handle === collection);
		if (target) {
			const known = new Set(target.fields.map(({ handle }) => handle));
			const pairs = [...fieldsFor(sources, create)].filter(([, handle]) => known.has(handle));
			return [name, { collection, fields: Object.fromEntries(pairs) }];
		}
		const fields = Object.entries(create.fields).map(([id, field]) => {
			const own = field.type === 'taxonomy' && !field.taxonomy && choice.taxonomies?.[id]?.handle;
			return [id, own && there.has(own) ? { ...field, taxonomy: own } : field] as const;
		});
		return [name, { ...move, create: { ...create, fields: Object.fromEntries(fields) } }];
	});
	return { ...choice, types: Object.fromEntries(moves) };
}
