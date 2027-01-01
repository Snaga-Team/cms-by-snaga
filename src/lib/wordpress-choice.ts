import type { FieldType } from './field-types.ts';
import type {
	WpKind,
	WpNewField,
	WpNewTaxonomy,
	WpNewType,
	WpSource,
	WpTarget,
	WpTargetField,
} from './server/import/wordpress/wordpress-types.ts';

const taken: Record<WpKind, readonly FieldType[]> = {
	html: ['rich_text', 'visual_editor', 'textarea'],
	text: ['textarea', 'text', 'rich_text'],
	line: ['text', 'textarea'],
	file: ['assets'],
	date: ['date', 'datetime'],
	terms: ['taxonomy'],
	value: [
		...(['text', 'textarea', 'rich_text', 'number', 'toggle', 'select', 'radio'] as const),
		...(['checkboxes', 'date', 'time', 'datetime', 'color', 'assets'] as const),
	],
};

/** Whether something of the old site can go into the field. */
export const fitsField = (kind: WpKind, { type }: { type: string }): boolean =>
	(taken[kind] as readonly string[]).includes(type);

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** How people usually call the field for it. */
const names: Record<string, readonly string[]> = {
	content: ['content', 'body', 'text', 'editor', 'article'],
	excerpt: ['excerpt', 'intro', 'summary', 'lead', 'teaser', 'description'],
	picture: ['cover', 'image', 'picture', 'photo', 'featuredimage', 'thumbnail', 'hero'],
	date: ['date', 'published', 'publishedat', 'publisheddate', 'postdate'],
	author: ['author', 'byline', 'writer', 'authorname'],
	seo_title: ['metatitle'],
	seo_description: ['metadescription'],
	'term:category': ['category', 'categories', 'topic', 'topics', 'section', 'sections'],
	'term:post_tag': ['tag', 'tags', 'topic', 'topics'],
};
/** There is seldom another field of the kind, so a strange name does not matter. */
const alone = new Set(['content', 'picture']);

/** Which field each source probably goes to. A field takes one source. */
export function proposeFields(
	sources: readonly WpSource[],
	fields: readonly WpTargetField[],
): Record<string, string> {
	const chosen: Record<string, string> = {};
	const free = new Set(fields);
	for (const { id, kind } of sources) {
		const own = id.startsWith('meta:') || !names[id] ? [plain(id.replace(/^\w+:/, ''))] : names[id];
		const fitting = [...free].filter((field) => fitsField(kind, field));
		const found =
			own
				.map((name) =>
					fitting.find(({ handle, label }) => plain(handle) === name || plain(label) === name),
				)
				.find(Boolean) ??
			(alone.has(id)
				? taken[kind].map((type) => fitting.find((field) => field.type === type)).find(Boolean)
				: undefined);
		if (!found || (alone.has(id) && found.type === 'textarea')) continue;
		chosen[id] = found.handle;
		free.delete(found);
	}
	return chosen;
}

/** All that a field of a new collection can be. */
export const newFieldTypes = [
	...(['text', 'textarea', 'rich_text', 'number', 'toggle', 'date', 'datetime'] as const),
	...(['assets', 'taxonomy'] as const),
] satisfies readonly WpNewType[];
const fresh: Record<WpKind, readonly WpNewType[]> = {
	html: ['rich_text', 'textarea'],
	text: ['textarea', 'text', 'rich_text'],
	line: ['text', 'textarea'],
	file: ['assets'],
	date: ['date', 'datetime'],
	terms: ['taxonomy'],
	value: newFieldTypes.filter((type) => type !== 'taxonomy'),
};

/**
 * What a field of a new collection can be for the source. Texts for search engines need a page, and
 * a new collection has none.
 */
export const newTypes = ({ id, kind }: Pick<WpSource, 'id' | 'kind'>): readonly WpNewType[] =>
	id.startsWith('seo_') ? [] : fresh[kind];

/** The fields of a new collection. `mayCreate`: also new taxonomies. */
export function proposeNewFields(
	sources: readonly WpSource[],
	taxonomies: readonly WpNewTaxonomy[],
	mayCreate: boolean,
): Record<string, WpNewField> {
	const chosen: Record<string, WpNewField> = {};
	for (const source of sources) {
		const type = source.guess ?? newTypes(source)[0];
		if (!type) continue;
		if (type !== 'taxonomy') {
			chosen[source.id] = { type };
			continue;
		}
		const own = [
			...(names[source.id] ?? []).slice(0, 2),
			plain(source.id.replace(/^\w+:/, '')),
			plain(source.label),
		];
		const known = taxonomies.find(({ handle, title }) =>
			own.some((name) => plain(handle) === name || plain(title) === name),
		);
		if (known) chosen[source.id] = { type, taxonomy: known.handle };
		else if (mayCreate) chosen[source.id] = { type };
	}
	return chosen;
}

/** The collection that is meant for the same. Undefined: a person has to say. */
export function proposeTarget(
	{ name, title }: { name: string; title: string },
	targets: readonly WpTarget[],
): WpTarget | undefined {
	const own =
		name === 'post'
			? ['blog', 'posts', 'post', 'news', 'articles', 'journal']
			: [name, `${name}s`, title];
	return own
		.map((one) =>
			targets.find(
				({ handle, title }) => plain(handle) === plain(one) || plain(title) === plain(one),
			),
		)
		.find(Boolean);
}
