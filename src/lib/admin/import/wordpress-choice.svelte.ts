import { SvelteSet } from 'svelte/reactivity';
import type {
	WpChoice,
	WpChoiceView,
	WpMove,
	WpNewField,
	WpNewTaxonomy,
	WpNewType,
	WpSource,
	WpTargetField,
} from '../../server/import/wordpress/wordpress-types.ts';
import { fitsField, newTypes, proposeFields, proposeNewFields } from '../../wordpress-choice.ts';
import { handleFrom } from '../handle-from.ts';

/** So many rows are shown at once. A plugin can add hundreds of fields. */
const SHOWN = 12;

/** The option that creates a collection or a taxonomy. No handle looks like this. */
export const NEW = '+';
/** Before the handle of a taxonomy, so that it is never mixed up with a type of a field. */
const TAXONOMY = 'taxonomy:';

const typeNames: Record<Exclude<WpNewType, 'taxonomy'>, string> = {
	text: 'Text',
	textarea: 'Textarea',
	rich_text: 'Rich Text',
	number: 'Number',
	toggle: 'Toggle',
	date: 'Date',
	datetime: 'Date and time',
	assets: 'Assets',
};

const optionOf = ({ type, taxonomy }: WpNewField): string =>
	type === 'taxonomy' ? TAXONOMY + (taxonomy ?? NEW) : type;
/** The new field that an option stands for. Without a handle the taxonomy is new too. */
export function fieldOf(option: string): WpNewField {
	if (!option.startsWith(TAXONOMY)) return { type: option as WpNewType };
	const taxonomy = option.slice(TAXONOMY.length);
	return { type: 'taxonomy', ...(taxonomy !== NEW && { taxonomy }) };
}

/** Title and handle of something that is not on the site yet. */
export class NewThing {
	title = $state('');
	/** Follows the title until the person writes one. */
	#own = $state<string>();
	readonly handle = $derived.by(() => this.#own ?? handleFrom(this.title));
	readonly #handles: RegExp;

	constructor(title: string, handles: RegExp, handle?: string) {
		this.title = title;
		this.#handles = handles;
		if (handle !== undefined && handle !== handleFrom(title)) this.#own = handle;
	}
	rename(handle: string) {
		this.#own = handle.trim();
	}
	readonly titleError = $derived.by(() => (this.title.trim() ? undefined : 'Title is required'));
	/** `others`: handles that are taken. */
	errorOf(others: readonly string[]): string | undefined {
		if (!this.handle) return 'Handle is required';
		if (this.handle.length > 60) return 'Handle is too long';
		if (!this.#handles.test(this.handle)) return 'Use lowercase letters, digits and _';
		return others.includes(this.handle) ? 'This handle is taken' : undefined;
	}
}

/** What is on the site. A field or a taxonomy can be added from this screen. */
class Site {
	targets = $state.raw<WpChoiceView['targets']>([]);
	taxonomies = $state.raw<readonly WpNewTaxonomy[]>([]);

	constructor({ targets, taxonomies }: Pick<WpChoiceView, 'targets' | 'taxonomies'>) {
		this.targets = targets;
		this.taxonomies = taxonomies;
	}
}

/** One type of WordPress and what happens to it. */
export class TypeChoice {
	readonly name: string;
	readonly title: string;
	readonly #sources: WpSource[];
	readonly #site: Site;
	readonly #mayCreate: WpChoiceView['mayCreate'];
	moves = $state(false);
	/** Its settings are shown. They fold, so that a person can look at one type at a time. */
	isOpen = $state(true);
	/** Handle of a collection, or `NEW`. */
	collection = $state('');
	readonly created: NewThing;
	readonly isNew = $derived.by(() => this.collection === NEW);
	/** Fields of the new collection by id of the source. */
	#created = $state.raw<Record<string, WpNewField>>({});
	/** Handles of fields by id of the source. */
	fields = $state.raw<Record<string, string>>({});
	/** All sources are shown, not only the first ones. */
	isWhole = $state(false);
	/** Those with a proposal come first. It stays when the person changes something. */
	#first = $state.raw<ReadonlySet<string>>(new Set());

	readonly #target = $derived.by(() =>
		this.#site.targets.find(({ handle }) => handle === this.collection),
	);
	readonly #sorted = $derived.by(() => [
		...this.#sources.filter(({ id }) => this.#first.has(id)),
		...this.#sources.filter(({ id }) => !this.#first.has(id)),
	]);
	readonly shown = $derived(
		this.isWhole ? this.#sorted : this.#sorted.slice(0, Math.max(SHOWN, this.#first.size)),
	);
	readonly hidden = $derived(this.#sorted.length - this.shown.length);
	/** Their entries would stay out. */
	readonly missing = $derived.by((): WpTargetField[] => {
		const filled = new Set(Object.values(this.fields));
		return (
			this.#target?.fields.filter(({ handle, required }) => required && !filled.has(handle)) ?? []
		);
	});

	/** What moves, by id of the source. */
	readonly #moving = $derived.by(() => (this.isNew ? this.#created : this.fields));
	readonly moving = $derived.by(() => Object.keys(this.#moving).length);
	/** Sources whose terms go to a new taxonomy. */
	readonly newTerms = $derived.by(() =>
		this.isNew
			? this.#sources.filter(({ id }) => {
					const field = this.#created[id];
					return field?.type === 'taxonomy' && !field.taxonomy;
				})
			: [],
	);
	/** Terms that have no field in the collection, which already has a blueprint. */
	readonly homeless = $derived.by(() =>
		this.isNew
			? []
			: this.#sources.filter(
					({ kind }) =>
						kind === 'terms' && !this.#target?.fields.some((field) => fitsField(kind, field)),
				),
	);

	/** Title of the collection, also of a new one. */
	readonly goesTo = $derived.by(() =>
		this.isNew ? this.created.title.trim() : (this.#target?.title ?? ''),
	);
	/** What stays behind and could get a field of its own in the collection that is there. */
	readonly lacking = $derived.by(() =>
		this.isNew || !this.#target || !this.#mayCreate.fields
			? []
			: this.#sources.filter(
					(source) => !this.fields[source.id] && this.newOptionsOf(source).length > 0,
				),
	);

	/** The main thing would stay behind, and that is easy to overlook. */
	readonly losesText = $derived.by(
		() => !this.#moving.content && this.#sources.some(({ id }) => id === 'content'),
	);

	constructor(
		{ name, title, sources }: WpChoiceView['types'][number],
		{ choice, mayCreate }: Pick<WpChoiceView, 'choice' | 'mayCreate'>,
		site: Site,
	) {
		this.name = name;
		this.title = title;
		this.#sources = sources;
		this.#site = site;
		this.#mayCreate = mayCreate;
		const before = choice.types[name];
		const create = mayCreate.collections ? before?.create : undefined;
		this.created = new NewThing(
			create?.title ?? title,
			/^[a-z][a-z0-9_]*$/,
			create && before?.collection,
		);
		if (create) {
			this.moves = true;
			this.collection = NEW;
			this.#create(create.fields);
			return;
		}
		// The collection can be gone since then.
		if (!before || !site.targets.some(({ handle }) => handle === before.collection)) return;
		this.moves = true;
		this.collection = before.collection;
		this.#show(before.fields);
	}

	#show(fields: Record<string, string>) {
		this.fields = fields;
		this.#sort(fields);
	}
	#create(fields: Record<string, WpNewField>) {
		this.#created = fields;
		this.#sort(fields);
	}
	#sort(fields: object) {
		// Standard ones have names that people know.
		this.#first = new Set(
			this.#sources
				.filter(({ id }) => Object.hasOwn(fields, id) || !id.startsWith('meta:'))
				.map(({ id }) => id),
		);
	}

	/** Another collection has other fields, so they are proposed anew. */
	goTo(collection: string) {
		this.collection = collection;
		if (collection === NEW) {
			const { taxonomies } = this.#mayCreate;
			this.#create(proposeNewFields(this.#sources, this.#site.taxonomies, taxonomies));
			return;
		}
		this.#show(proposeFields(this.#sources, this.#target?.fields ?? []));
	}

	/** The chosen option of the source. Empty: it does not move. */
	chosenOf({ id }: WpSource): string {
		if (!this.isNew) return this.fields[id] ?? '';
		const field = this.#created[id];
		return field ? optionOf(field) : '';
	}

	/** What a new field for the source can be. */
	newOptionsOf({ id, kind }: WpSource): { value: string; label: string }[] {
		return newTypes({ id, kind }).flatMap((type) => {
			if (type !== 'taxonomy') return [{ value: type, label: typeNames[type] }];
			const known = this.#site.taxonomies.map(({ handle, title }) => ({
				value: TAXONOMY + handle,
				label: title,
			}));
			const fresh = { value: TAXONOMY + NEW, label: 'New taxonomy' };
			return this.#mayCreate.taxonomies ? [fresh, ...known] : known;
		});
	}
	/** The option that fits the source best. */
	proposalOf(source: WpSource): string {
		const { taxonomies } = this.#mayCreate;
		const field = proposeNewFields([source], this.#site.taxonomies, taxonomies)[source.id];
		return field ? optionOf(field) : (this.newOptionsOf(source)[0]?.value ?? '');
	}

	/** Fields of the collection. Of a new one: what the field can be. */
	optionsOf(source: WpSource): { value: string; label: string }[] {
		if (this.isNew) return this.newOptionsOf(source);
		const { id, kind } = source;
		const owners = new Map(Object.entries(this.fields).map(([source, field]) => [field, source]));
		return (this.#target?.fields ?? [])
			.filter((field) => fitsField(kind, field))
			.map(({ handle, label }) => {
				const owner = owners.get(handle);
				const other =
					owner && owner !== id ? this.#sources.find((source) => source.id === owner) : undefined;
				return { value: handle, label: other ? `${label} (now ${other.label})` : label };
			});
	}

	/** A field takes one source: the one before loses it. An empty handle: it does not move. */
	put(source: string, field: string) {
		if (this.isNew) {
			const { [source]: _before, ...others } = this.#created;
			this.#created = field ? { ...others, [source]: fieldOf(field) } : others;
			return;
		}
		const others = Object.entries(this.fields).filter(
			([id, handle]) => id !== source && handle !== field,
		);
		this.fields = Object.fromEntries(field ? [...others, [source, field]] : others);
	}

	/** For the server. */
	get value(): WpMove {
		if (!this.isNew) return { collection: this.collection, fields: this.fields };
		const { handle, title } = this.created;
		return {
			collection: handle,
			fields: {},
			create: { title: title.trim(), fields: this.#created },
		};
	}
}

/** What to take from the export. It lives as long as the screen, over all its tabs. */
export class Choice {
	readonly types: TypeChoice[];
	readonly #site: Site;
	readonly mayCreate: WpChoiceView['mayCreate'];
	/** By id of the source. Collections that have the same terms share one. */
	readonly #created: ReadonlyMap<string, NewThing>;
	readonly #entries: WpChoiceView['entries'];
	readonly #typeOf: Map<string, string>;
	readonly without: SvelteSet<string>;
	/** Only of types that move. */
	readonly total = $derived.by(() =>
		this.types.reduce((sum, type) => sum + (this.#moves(type) ? this.countOf(type.name) : 0), 0),
	);

	constructor(view: WpChoiceView) {
		this.#site = new Site(view);
		this.types = view.types.map((type) => new TypeChoice(type, view, this.#site));
		this.mayCreate = view.mayCreate;
		const terms = view.types.flatMap(({ sources }) =>
			sources.filter(({ kind }) => kind === 'terms'),
		);
		this.#created = new Map(
			terms.map(({ id, label }) => {
				const before = view.choice.taxonomies?.[id];
				return [id, new NewThing(before?.title ?? label, /^[a-z0-9_-]+$/, before?.handle)];
			}),
		);
		this.#entries = view.entries;
		this.#typeOf = new Map(view.entries.map(({ id, type }) => [id, type]));
		this.without = new SvelteSet(view.choice.without);
	}

	get targets(): WpChoiceView['targets'] {
		return this.#site.targets;
	}
	get taxonomies(): readonly WpNewTaxonomy[] {
		return this.#site.taxonomies;
	}
	/** It was just created on the site. */
	addTaxonomy(one: WpNewTaxonomy) {
		this.#site.taxonomies = [...this.#site.taxonomies, one];
	}
	/** The same of fields at the end of the blueprint of a collection. */
	addFields(collection: string, fields: readonly WpTargetField[]) {
		this.#site.targets = this.#site.targets.map((target) =>
			target.handle === collection ? { ...target, fields: [...target.fields, ...fields] } : target,
		);
	}

	#moves = ({ moves, collection }: TypeChoice) => moves && collection !== '';

	/** New taxonomies that are really needed, by id of the source. */
	readonly #needed = $derived.by(
		() =>
			new Set(
				this.types.filter(this.#moves).flatMap(({ newTerms }) => newTerms.map(({ id }) => id)),
			),
	);
	/** The new taxonomy for the terms of the source. */
	taxonomyOf = (id: string): NewThing => this.#created.get(id)!;
	taxonomyError(id: string): string | undefined {
		const others = [...this.#needed].filter((one) => one !== id);
		const handles = others.map((one) => this.taxonomyOf(one).handle);
		return this.taxonomyOf(id).errorOf([
			...this.taxonomies.map(({ handle }) => handle),
			...handles,
		]);
	}
	collectionError(type: TypeChoice): string | undefined {
		const others = this.types.filter((one) => one !== type && one.isNew && this.#moves(one));
		return type.created.errorOf([
			...this.targets.map(({ handle }) => handle),
			...others.map(({ created }) => created.handle),
		]);
	}
	/** Something about the type needs a look, also when it is folded. */
	needsAttention(type: TypeChoice): boolean {
		if (!this.#moves(type)) return type.moves;
		return (
			type.losesText ||
			type.missing.length > 0 ||
			(type.isNew && !!(type.created.titleError || this.collectionError(type))) ||
			type.newTerms.some(({ id }) => this.taxonomyOf(id).titleError || this.taxonomyError(id))
		);
	}
	/** Names of all new things are right. */
	readonly isReady = $derived.by(
		() =>
			this.types.every(
				(type) =>
					!type.isNew ||
					!this.#moves(type) ||
					(!type.created.titleError && !this.collectionError(type)),
			) &&
			[...this.#needed].every((id) => !this.taxonomyOf(id).titleError && !this.taxonomyError(id)),
	);

	/** Chosen entries of the type, whether it moves or not. */
	countOf(name: string): number {
		return this.#entries.filter(({ id, type }) => type === name && !this.without.has(id)).length;
	}
	allOf(name: string): number {
		return this.#entries.filter(({ type }) => type === name).length;
	}

	/** The entry can move, and its type does. */
	isOffered(id: string): boolean {
		const name = this.#typeOf.get(id);
		return this.types.some((type) => type.name === name && this.#moves(type));
	}
	has(id: string): boolean {
		return this.isOffered(id) && !this.without.has(id);
	}
	set(ids: readonly string[], isChosen: boolean) {
		for (const id of ids) {
			if (isChosen) this.without.delete(id);
			else if (this.#typeOf.has(id)) this.without.add(id);
		}
	}

	/** For the server. */
	get value(): WpChoice {
		const moving = this.types.filter(this.#moves);
		return {
			types: Object.fromEntries(moving.map((type) => [type.name, type.value])),
			taxonomies: Object.fromEntries(
				[...this.#needed].map((id) => {
					const { handle, title } = this.taxonomyOf(id);
					return [id, { handle, title: title.trim() }];
				}),
			),
			without: [...this.without],
		};
	}
}
