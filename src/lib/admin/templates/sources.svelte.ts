import { isLayoutField } from '../../field-types.ts';
import {
	addressMisfit,
	fileMisfit,
	ITEM_ADDRESS,
	misfit,
	SEARCH_LIST,
	type FileText,
	type Source,
} from '../../bindings.ts';
import { adminPath } from '../../admin-path.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import type { Values } from '../../merge.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { Field } from '../../server/blueprints/blueprint-schema.ts';
import type { SourceList, SourceSet, SourcesView } from '../../server/templates/templates-types.ts';
import { api } from '../api.ts';

export const textNames: Record<FileText, string> = {
	title: 'Title',
	alt: 'Alt text',
	description: 'Description',
};

export const ADDRESS_LABEL = 'Page address';
const mayShow = (field: Field) =>
	!['visual_editor', 'divider', 'instructions'].includes(field.type) && !isLayoutField(field);

interface Options {
	/** Collections that show the elements, or the one of the entry. */
	collections: { title: string; fields: readonly Field[] }[];
	/** Of the entry that is shown. */
	values: () => Values | undefined;
	files: () => Record<string, AssetRow>;
	locale: string;
	originLocale: string;
	/** Where a field of the entry is edited. Undefined: there is no entry to edit. */
	entryHref: (handle: string) => string | undefined;
}
/** `card`: the Collection List around the element, with the collection that it shows. */
export type CardPlace = { list: string | undefined } | undefined;
export interface Choice {
	source: Source;
	label: string;
	type: Field['type'];
	/** Why it cannot supply the property. */
	refused: string | undefined;
}

/** Where properties of elements can take their values from, and what is there now. */
export class Sources {
	readonly #options: Options;
	/** Only those the person may see. Undefined: not loaded yet. */
	#view = $state.raw<SourcesView>();
	#isLoaded = $state(false);

	constructor(options: Options) {
		this.#options = options;
		const query = new URLSearchParams({ locale: options.locale });
		void api('GET', `sources?${query}`).then((result) => {
			if (result.ok) this.#view = result.data;
			this.#isLoaded = true;
		});
	}

	#listOf = (card: CardPlace): SourceList | undefined =>
		this.#view?.collections.find(({ handle }) => handle === card?.list);
	/** Of the entry that a card shows. Undefined outside a list, and when its collection is closed. */
	itemChoices(prop: Field, card: CardPlace): { title: string; choices: Choice[] } | undefined {
		const list = this.#listOf(card);
		if (!list) return undefined;
		const choices = list.fields.filter(mayShow).map((field): Choice => ({
			source: { item: field.handle },
			label: field.label,
			type: field.type,
			refused: misfit(prop, field),
		}));
		const refused = list.hasPages ? addressMisfit(prop) : `Entries of ${list.title} have no pages`;
		// Only a link leads somewhere, so other properties do not hear of it.
		if (prop.type === 'link') {
			const source = { item: ITEM_ADDRESS };
			choices.unshift({ source, label: ADDRESS_LABEL, type: 'link', refused });
		}
		return { title: list.title, choices };
	}
	/** Fields of the entry, first those of every collection. */
	entryChoices(prop: Field): Choice[] {
		const { collections } = this.#options;
		const fields = new Map<string, Field>();
		for (const collection of collections) {
			for (const field of collection.fields) {
				if (mayShow(field) && !fields.has(field.handle)) fields.set(field.handle, field);
			}
		}
		return [...fields.values()].map((field) => {
			let refused: string | undefined;
			for (const { title, fields } of collections) {
				const own = fields.find(({ handle }) => handle === field.handle);
				refused ??= own ? misfit(prop, own) : `${title} has no field “${field.label}”`;
			}
			return { source: { entry: field.handle }, label: field.label, type: field.type, refused };
		});
	}
	globalChoices(prop: Field): (SourceSet & { choices: Choice[] })[] {
		return (this.#view?.globals ?? []).map((set) => ({
			...set,
			choices: set.fields.map((field) => ({
				source: { global: set.handle, field: field.handle },
				label: field.label,
				type: field.type,
				refused: misfit(prop, field),
			})),
		}));
	}
	/** What of a file the property can take. */
	fileChoices = (prop: Field): (FileText | undefined)[] =>
		prop.type === 'assets'
			? // Such a property chooses its own file.
				[]
			: ([undefined, 'title', 'alt', 'description'] as const).filter(
					(text) => fileMisfit(prop, text, undefined) === undefined,
				);

	#setOf = (handle: string) => this.#view?.globals.find((set) => set.handle === handle);
	/** A source that is closed to the person, or gone. */
	isClosed(source: Source, card: CardPlace): boolean {
		if ('item' in source) return this.#isLoaded && !this.#listOf(card);
		if ('entry' in source) return this.#fieldOf(source) === undefined;
		if ('global' in source) return this.#isLoaded && !this.#fieldOf(source);
		return this.#options.files()[source.file[0].asset] === undefined;
	}
	/** What is wrong with a source that the person may see. */
	problemOf(prop: Field, source: Source, card: CardPlace): string | undefined {
		const list = 'item' in source ? this.#listOf(card) : undefined;
		if (!list || !('item' in source)) return undefined;
		const isSame = (choice: Choice) =>
			'item' in choice.source && choice.source.item === source.item;
		const choice = this.itemChoices(prop, card)!.choices.find(isSame);
		return choice ? choice.refused : `${list.title} has no field “${labelFrom(source.item)}”`;
	}
	#fieldOf(source: Source): Field | undefined {
		if ('file' in source || 'item' in source) return undefined;
		const [fields, name] =
			'entry' in source
				? [this.#options.collections.flatMap(({ fields }) => fields), source.entry]
				: [this.#setOf(source.global)?.fields ?? [], source.field];
		return fields.find(({ handle }) => handle === name);
	}
	/** `Title`, `Contacts / City`, `studio.jpg / Alt text`. */
	nameOf(source: Source, card: CardPlace): string {
		if ('item' in source) {
			const list = this.#listOf(card);
			const field = list?.fields.find(({ handle }) => handle === source.item);
			const name =
				source.item === ITEM_ADDRESS ? ADDRESS_LABEL : (field?.label ?? labelFrom(source.item));
			return `${list?.title ?? 'Entry of the list'} / ${name}`;
		}
		if ('file' in source) {
			const file = this.#options.files()[source.file[0].asset]?.name ?? 'Unknown file';
			return source.text ? `${file} / ${textNames[source.text]}` : file;
		}
		const label = this.#fieldOf(source)?.label;
		if ('entry' in source) return label ?? labelFrom(source.entry);
		const set = this.#setOf(source.global)?.title ?? labelFrom(source.global);
		return `${set} / ${label ?? labelFrom(source.field)}`;
	}
	/** Every card has its own, so there is none for a field of the entry in a list. */
	valueOf(source: Source): unknown {
		if ('item' in source) return undefined;
		if ('entry' in source) return this.#options.values()?.[source.entry];
		if ('global' in source) return this.#setOf(source.global)?.values[source.field];
		const { asset } = source.file[0];
		if (!source.text) return [{ asset }];
		const texts = this.#options.files()[asset]?.[source.text];
		return texts?.[this.#options.locale] ?? texts?.[this.#options.originLocale];
	}
	hrefOf(source: Source, card: CardPlace): string | undefined {
		if ('item' in source) {
			const list = this.#listOf(card);
			// Results are of several collections.
			return list && list.handle !== SEARCH_LIST ? `/admin/${adminPath(list.handle)}` : undefined;
		}
		if ('entry' in source) return this.#options.entryHref(source.entry);
		if (this.isClosed(source, card)) return undefined;
		if ('file' in source) return `/admin/assets?asset=${source.file[0].asset}`;
		const query = new URLSearchParams({ locale: this.#options.locale, field: source.field });
		return `/admin/globals/${source.global}?${query}`;
	}
}
