import { ANY_CONTAINER } from '../../asset-types.ts';
import { entryId } from '../../relations.ts';
import { textIn } from '../../taxonomy.ts';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { listContainers, readLibrary } from '../assets/assets.ts';
import type { Asset } from '../assets/asset-schemas.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { listShownEntries, originOf } from '../content/entry-files.ts';
import type { Entry, Project } from '../content/entry-types.ts';
import { idOf, listTerms, nameOf } from '../taxonomies/taxonomies.ts';

/** What a cell can name: a term, an entry or a file. */
export interface Named {
	id: string;
	/** The best way to write it in a cell. */
	name: string;
}
export interface Names {
	/** One item, several with the same name, or none. */
	find: (name: string) => Named[];
	/** What to write instead, when the cell has the title of the thing. */
	suggest: (name: string) => string | undefined;
	all: Named[];
}

const plain = (name: string) => name.trim().normalize('NFC').toLowerCase();

/** `tiers`: names from the best kind to the worst. A worse one counts when no better one fits. */
function namesOf(items: (Named & { tiers: (string | undefined)[]; title: string })[]): Names {
	const tiers: Map<string, Named[]>[] = [];
	const titles = new Map<string, string>();
	for (const { id, name, tiers: own, title } of items) {
		own.forEach((text, tier) => {
			if (!text) return;
			const known = (tiers[tier] ??= new Map<string, Named[]>());
			known.set(plain(text), [...(known.get(plain(text)) ?? []), { id, name }]);
		});
		if (!titles.has(plain(title))) titles.set(plain(title), name);
	}
	return {
		find: (name) => tiers.map((tier) => tier?.get(plain(name))).find(Boolean) ?? [],
		suggest: (name) => titles.get(plain(name)),
		all: items.map(({ id, name }) => ({ id, name })),
	};
}

const slugsOf = (entry: Entry | undefined) => (entry?.draft ?? entry?.live)?.data.slug || undefined;

async function termNames(project: Project, taxonomy: string, locale: string): Promise<Names> {
	const origin = originOf(project);
	const terms = await listTerms(project.root, taxonomy, origin);
	return namesOf(
		terms.map((term) => {
			const slug = textIn(term.data.slug, locale, origin);
			return {
				id: idOf(term),
				name: slug || term.key,
				tiers: [term.data.slug?.[locale], term.data.slug?.[origin], term.key],
				title: nameOf(term, locale, origin),
			};
		}),
	);
}

/** Only what the person may see: a message about another entry would tell that it exists. */
async function entryNames(
	project: Project,
	access: Access,
	collections: readonly string[],
	locale: string,
): Promise<Names> {
	const origin = originOf(project);
	const items = [];
	for (const collection of collections) {
		const shown = (await listShownEntries(project.root, collection)).filter((entry) =>
			can(access, 'view', collection, entry.locale),
		);
		for (const [key, entries] of Map.groupBy(shown, (entry) => entry.key)) {
			const own = entries.find((entry) => entry.locale === locale);
			const first = entries.find((entry) => entry.locale === origin);
			const best = own ?? first ?? entries[0]!;
			const slug = slugsOf(own) ?? slugsOf(first);
			const name = collections.length > 1 ? `${collection}/${slug ?? key}` : (slug ?? key);
			items.push({
				id: entryId(collection, key),
				name,
				tiers: [name, slugsOf(own), slugsOf(first), key],
				title: String((best.draft ?? best.live)?.data.title ?? ''),
			});
		}
	}
	return namesOf(items);
}

async function assetNames(
	assets: Asset[],
	{ folder }: Extract<Field, { type: 'assets' }>,
): Promise<Names> {
	const inside = assets.filter(
		(asset) => !folder || asset.folder === folder || asset.folder.startsWith(`${folder}/`),
	);
	const amount = Map.groupBy(inside, ({ name }) => plain(name));
	return namesOf(
		inside.map((asset) => {
			const path = asset.folder ? `${asset.folder}/${asset.name}` : asset.name;
			return {
				id: asset.id,
				name: amount.get(plain(asset.name))!.length > 1 ? path : asset.name,
				tiers: [path, asset.name],
				title: '',
			};
		}),
	);
}

/** By handle of the field. Read once for the whole file. */
export async function readNames(
	project: Project,
	access: Access,
	fields: readonly Field[],
	locale: string,
): Promise<ReadonlyMap<string, Names>> {
	const found = new Map<string, Names>();
	const files = new Map<string, Asset[]>();
	if (fields.some(({ type }) => type === 'assets')) {
		for (const container of await listContainers(project.root)) {
			files.set(container.handle, (await readLibrary(project.root, container)).assets);
		}
	}
	for (const field of fields) {
		if (field.type === 'taxonomy') {
			found.set(field.handle, await termNames(project, field.taxonomy, locale));
		} else if (field.type === 'entries') {
			found.set(field.handle, await entryNames(project, access, field.collections, locale));
		} else if (field.type === 'assets') {
			const assets =
				field.container === ANY_CONTAINER
					? [...files.values()].flat()
					: (files.get(field.container) ?? []);
			found.set(field.handle, await assetNames(assets, field));
		}
	}
	return found;
}
