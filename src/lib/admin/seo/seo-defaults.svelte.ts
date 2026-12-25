import type { AssetUse } from '../../asset-types.ts';
import type { SocialImage } from '../../field-types.ts';
import { same } from '../../merge.ts';
import type { SeoDefaultsView } from '../../server/seo/seo-defaults-types.ts';
import type { SeoOwner } from '../../server/seo/seo-types.ts';
import { adoptTexts, flatTexts } from '../localized.ts';
import type { SchemaMap } from '../../server/seo/structured-data-types.ts';
import { connected, suggestMap } from './schema-map.ts';
import { SocialForm } from './social-form.svelte.ts';

export interface SourceRow {
	id: number;
	/** Empty until the person chooses. Such a row is not saved. */
	value: string;
}
let ids = 0;
const rowsOf = (values: readonly string[]): SourceRow[] =>
	values.map((value) => ({ id: ids++, value }));
const names = {
	title: 'title template',
	description: 'order of descriptions',
	social_title: 'social title',
	social_description: 'social description',
	images: 'order of social images',
	social_image: 'social image',
	x_title: 'X title',
	x_description: 'X description',
	x_image: 'X image',
	index: 'indexing of its pages',
	follow: 'following of links',
	schema: 'structured data',
};
/** Fields in the order of use: for descriptions and for pictures. */
export type SourceList = 'description' | 'images';

/** SEO of a collection or a taxonomy in the hands of a person. It is saved apart from the site. */
export class SeoDefaultsForm extends SocialForm<SeoDefaultsView> {
	hasFields = $state(true);
	index = $state(true);
	follow = $state(true);
	sources = $state.raw<Record<SourceList, SourceRow[]>>({ description: [], images: [] });
	/** Empty without structured data. */
	schemaType = $state('');
	/** Sources by property. */
	map = $state.raw<SchemaMap>({});
	protected readonly aboveName = 'From site';

	constructor(view: SeoDefaultsView) {
		super(apiPath(view), view.sites[0]!.locale);
		this.start(view);
	}
	protected override start(view: SeoDefaultsView) {
		super.start(view);
		this.hasFields = view.hasFields;
		this.index = view.index;
		this.follow = view.follow;
		this.sources = { description: rowsOf(view.description), images: rowsOf(view.images) };
		this.schemaType = view.schemaType ?? '';
		this.map = view.schemaMap;
		this.#showProblems();
	}
	/** What was wrong before the person came, such as a field that is gone. */
	#showProblems() {
		const { schemaProblems } = this.view;
		this.errors = {
			...this.errors,
			...Object.fromEntries(
				schemaProblems.map(({ property, message }) => [`schema.${property}`, message]),
			),
		};
	}
	readonly schema = $derived.by(() =>
		this.view.schemas.find(({ type }) => type === this.schemaType),
	);
	readonly #isSchemaChanged = $derived.by(
		() => this.schemaType !== (this.view.schemaType ?? '') || !same(this.map, this.view.schemaMap),
	);
	#onschema() {
		this.forgetArea('schema');
		if (!this.#isSchemaChanged) this.#showProblems();
	}
	/** Connects what it can by itself. The stored schema comes back as it was. */
	setSchema(type: string) {
		this.schemaType = type;
		const { view, schema } = this;
		if (type === view.schemaType) this.map = view.schemaMap;
		else this.map = schema ? suggestMap(schema, view.schemaSources) : {};
		this.#onschema();
	}
	setProperty(property: string, source: string) {
		this.map = connected({ ...this.map, [property]: source });
		this.#onschema();
	}
	protected override adopt(view: SeoDefaultsView) {
		if (!this.dirty) return this.start(view);
		const { changes, sources, hasFields, index, follow, schemaType, map, socialState } = this;
		const merged = adoptTexts(this.base, this.values, flatTexts(view.texts));
		this.start(view);
		this.values = merged.values;
		if ('fields' in changes) this.hasFields = hasFields;
		if ('index' in changes) this.index = index;
		if ('follow' in changes) this.follow = follow;
		for (const list of ['description', 'images'] as const) {
			if (list in changes) this.sources = { ...this.sources, [list]: sources[list] };
		}
		this.keepPictures(socialState, changes);
		if ('schema' in changes) {
			this.schemaType = schemaType;
			this.map = map;
			this.forgetArea('schema');
		}
		if ('texts' in changes) this.errors = merged.clashes;
	}

	#filled = (list: SourceList) => this.sources[list].filter(({ value }) => value);
	readonly changes = $derived.by(() => {
		const { view, texts } = this;
		const [description, images] = (['description', 'images'] as const).map((list) =>
			this.#filled(list).map(({ value }) => value),
		);
		return {
			...(Object.keys(texts).length > 0 && { texts }),
			...(this.hasFields !== view.hasFields && { fields: this.hasFields }),
			...(this.index !== view.index && { index: this.index }),
			...(this.follow !== view.follow && { follow: this.follow }),
			...(!same(description, view.description) && { description }),
			...(!same(images, view.images) && { images }),
			...this.pictureChanges,
			...(this.#isSchemaChanged && { schema: { type: this.schemaType, map: this.map } }),
		};
	});
	readonly changed = $derived.by(() => {
		const { texts = {}, fields, ...rest } = this.changes;
		return [
			...[...Object.keys(texts), ...Object.keys(rest)].map(
				(part) => names[part as keyof typeof names],
			),
			...(fields !== undefined ? [`SEO fields ${this.hasFields ? 'enabled' : 'disabled'}`] : []),
		];
	});

	mayEditSocial = (locale: string) => this.view.may.locales.includes(locale);
	readonly mayShareSocial = $derived.by(() => this.view.may.shared);
	protected override above(name: string, locale: string): string {
		// The descriptions of this level come from the pages, so there is no text to show.
		if (name.endsWith('description') && this.#filled('description').length > 0) return '';
		return this.view.behind[name as keyof SeoDefaultsView['behind']][locale] ?? '';
	}
	override pictureAbove(name: SocialImage): AssetUse | undefined {
		const { social_image, x_image } = this.view.siteImages;
		return (name === 'x_image' ? x_image[0] : undefined) ?? social_image[0];
	}
	protected override keyOf(area: string, at: string | undefined): string {
		if (area === 'images' || (area === 'description' && at)) {
			return `source.${this.#filled(area)[Number(at)]?.id}`;
		}
		return at ? `${area}.${at}` : area;
	}

	#setSources(list: SourceList, rows: SourceRow[]) {
		this.sources = { ...this.sources, [list]: rows };
	}
	setSource(list: SourceList, id: number, value: string) {
		this.#setSources(
			list,
			this.sources[list].map((one) => (one.id === id ? { id, value } : one)),
		);
		this.forget(`source.${id}`);
	}
	addSource(list: SourceList): number {
		const id = ids++;
		this.#setSources(list, [...this.sources[list], { id, value: '' }]);
		return id;
	}
	removeSource(list: SourceList, id: number) {
		this.#setSources(
			list,
			this.sources[list].filter((one) => one.id !== id),
		);
		this.forget(`source.${id}`);
	}
	moveSource(list: SourceList, id: number, to: number) {
		const rows = this.sources[list];
		const from = rows.findIndex((one) => one.id === id);
		if (from < 0 || to < 0 || to >= rows.length || from === to) return;
		this.#setSources(list, rows.toSpliced(from, 1).toSpliced(to, 0, rows[from]!));
	}
}

export const apiPath = ({ kind, handle }: SeoOwner) => `seo/${kind}/${handle}` as const;
/** The form, with the page to go back to. */
export const defaultsHref = (owner: SeoOwner, from: string) =>
	`/admin/${apiPath(owner)}?${new URLSearchParams({ from })}`;
/** The same form at its structured data. With a mistake there it has the focus. */
export const schemaHref = (owner: SeoOwner, from: string) =>
	`/admin/${apiPath(owner)}?${new URLSearchParams({ tab: 'structured-data', from })}`;
