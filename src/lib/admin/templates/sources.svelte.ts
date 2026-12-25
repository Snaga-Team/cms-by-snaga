import { isLayoutField } from '../../field-types.ts';
import { fileMisfit, misfit, type FileText, type Source } from '../../bindings.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import type { Values } from '../../merge.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { Field } from '../../server/blueprints/blueprint-schema.ts';
import type { SourceSet } from '../../server/templates/templates-types.ts';
import { api } from '../api.ts';

export const textNames: Record<FileText, string> = {
	title: 'Title',
	alt: 'Alt text',
	description: 'Description',
};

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
export interface Choice {
	source: Source;
	field: Field;
	/** Why it cannot supply the property. */
	refused: string | undefined;
}

/** Where properties of elements can take their values from, and what is there now. */
export class Sources {
	readonly #options: Options;
	/** Only those the person may see. Undefined: not loaded yet. */
	sets = $state.raw<SourceSet[]>();

	constructor(options: Options) {
		this.#options = options;
		const query = new URLSearchParams({ locale: options.locale });
		void api('GET', `sources?${query}`).then((result) => {
			this.sets = result.ok ? result.data : [];
		});
	}

	/** Fields of the entry, first those of every collection. */
	entryChoices(prop: Field): Choice[] {
		const { collections } = this.#options;
		const fields = new Map<string, Field>();
		for (const collection of collections) {
			for (const field of collection.fields) {
				const isShown = !['visual_editor', 'divider', 'instructions'].includes(field.type);
				if (isShown && !isLayoutField(field) && !fields.has(field.handle)) {
					fields.set(field.handle, field);
				}
			}
		}
		return [...fields.values()].map((field) => {
			let refused: string | undefined;
			for (const { title, fields } of collections) {
				const own = fields.find(({ handle }) => handle === field.handle);
				refused ??= own ? misfit(prop, own) : `${title} has no field “${field.label}”`;
			}
			return { source: { entry: field.handle }, field, refused };
		});
	}
	globalChoices(prop: Field): (SourceSet & { choices: Choice[] })[] {
		return (this.sets ?? []).map((set) => ({
			...set,
			choices: set.fields.map((field) => ({
				source: { global: set.handle, field: field.handle },
				field,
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

	#setOf = (handle: string) => this.sets?.find((set) => set.handle === handle);
	/** A source that is closed to the person, or gone. */
	isClosed(source: Source): boolean {
		if ('entry' in source) return this.#fieldOf(source) === undefined;
		if ('global' in source) return this.sets !== undefined && !this.#fieldOf(source);
		return this.#options.files()[source.file[0].asset] === undefined;
	}
	#fieldOf(source: Source): Field | undefined {
		if ('file' in source) return undefined;
		const [fields, name] =
			'entry' in source
				? [this.#options.collections.flatMap(({ fields }) => fields), source.entry]
				: [this.#setOf(source.global)?.fields ?? [], source.field];
		return fields.find(({ handle }) => handle === name);
	}
	/** `Title`, `Contacts / City`, `studio.jpg / Alt text`. */
	nameOf(source: Source): string {
		if ('file' in source) {
			const file = this.#options.files()[source.file[0].asset]?.name ?? 'Unknown file';
			return source.text ? `${file} / ${textNames[source.text]}` : file;
		}
		const label = this.#fieldOf(source)?.label;
		if ('entry' in source) return label ?? labelFrom(source.entry);
		const set = this.#setOf(source.global)?.title ?? labelFrom(source.global);
		return `${set} / ${label ?? labelFrom(source.field)}`;
	}
	valueOf(source: Source): unknown {
		if ('entry' in source) return this.#options.values()?.[source.entry];
		if ('global' in source) return this.#setOf(source.global)?.values[source.field];
		const { asset } = source.file[0];
		if (!source.text) return [{ asset }];
		const texts = this.#options.files()[asset]?.[source.text];
		return texts?.[this.#options.locale] ?? texts?.[this.#options.originLocale];
	}
	hrefOf(source: Source): string | undefined {
		if ('entry' in source) return this.#options.entryHref(source.entry);
		if (this.isClosed(source)) return undefined;
		if ('file' in source) return `/admin/assets?asset=${source.file[0].asset}`;
		const query = new URLSearchParams({ locale: this.#options.locale, field: source.field });
		return `/admin/globals/${source.global}?${query}`;
	}
}
