import {
	type RawField,
	type RawFieldset,
	detach,
	isNested,
	labelOf,
	levelsIn,
} from '../../../blueprint-draft.ts';
import {
	cardsIn,
	FLAT,
	insertField,
	removeFields,
	takenBy,
	unique,
	type Card,
} from '../blueprint-edit.ts';
import type { BuilderPlace } from './place.svelte.ts';

/** Fields that are shared by a fieldset: it is put in, detached or made of fields. */
export class FieldsetLinks {
	readonly #at: BuilderPlace;
	readonly #patch: (key: string, patch: Partial<RawField>) => void;

	constructor(at: BuilderPlace, patch: (key: string, patch: Partial<RawField>) => void) {
		this.#at = at;
		this.#patch = patch;
	}

	/** Puts the fieldset under a name of its own, or gives its fields to an empty group. */
	readonly insertFieldset = (
		{ handle: fieldset, title }: RawFieldset,
		target: { section: string; handle: string } | { key: string },
	) => {
		if ('key' in target) {
			this.#patch(target.key, { fieldset, fields: undefined, sections: undefined });
			return void this.#at.focusSetting('linked-fieldset');
		}
		const { section, handle } = target;
		const field: RawField = { handle, type: 'group', label: title, fieldset };
		const { layout, key } = insertField(this.#at.layout, field, section);
		this.#at.layout = layout;
		this.#at.panel = 'settings';
		this.#at.selected = { kind: 'fields', keys: [key] };
		void this.#at.focusSetting('setting-label');
	};
	/** The fields become its own, with the same handles. */
	readonly detach = (card: Card) => {
		const source = this.#at.fieldsetOf(card);
		if (!source) return;
		const { fields, sections } = detach(card.field, source);
		this.#patch(card.key, { fieldset: undefined, fields, sections });
		void this.#at.focusSetting('edit-fields');
	};
	/** A group of its own gives its fields: then no path changes. */
	#isWhole = (cards: Card[]) =>
		cards.length === 1 && isNested(cards[0]!.field) && cards[0]!.field.fieldset === undefined;
	/** Why the fields cannot become a fieldset. */
	readonly shareProblem = (cards: Card[]): string | undefined => {
		if (this.#isWhole(cards)) {
			const start = [...(this.#at.origin ?? []), `${cards[0]!.saved}/`].join('/');
			const isRenamed = this.#at.moves.some(({ from }) => from.startsWith(start));
			return isRenamed ? 'Save the new handles of its fields first.' : undefined;
		}
		const system = cards.find(this.#at.isSystem);
		if (system) return `${labelOf(system.field)} is protected: the CMS needs it.`;
		const used = cards.find((card) => this.#at.usesOf(card) > 0);
		if (used) {
			return `${labelOf(used.field)} has saved values, and a fieldset would change their paths. Only fields without values can be shared like this.`;
		}
		const levels = levelsIn(
			cards.map(({ field }) => field),
			this.#at.fieldsetNamed,
		);
		return this.#at.depthProblem(1 + levels);
	};
	/** What goes to the new fieldset. */
	readonly shared = (cards: Card[]): Pick<RawFieldset, 'fields' | 'sections'> => {
		if (this.#isWhole(cards)) {
			const { fields = [], sections } = cards[0]!.field;
			return { fields, ...(sections && { sections }) };
		}
		return { fields: cards.map(({ field: { section: _, ...field } }) => field as RawField) };
	};
	/** After the file was made: the fields give their place to it. */
	readonly replaceShared = (cards: Card[], made: RawFieldset) => {
		this.#at.file = {
			...this.#at.file,
			fieldsets: [...this.#at.file.fieldsets, made].sort((a, b) =>
				a.title.localeCompare(b.title, 'en'),
			),
		};
		if (this.#isWhole(cards)) return this.insertFieldset(made, { key: cards[0]!.key });
		const keys = cards.map(({ key }) => key);
		const { section = FLAT } = cards[0]!.field;
		const rest = cardsIn(this.#at.layout, section);
		const before = rest
			.slice(rest.findIndex(({ key }) => key === keys[0]))
			.find(({ key }) => !keys.includes(key))?.key;
		const layout = removeFields(this.#at.layout, keys);
		const taken = [...layout.cards.map(({ field }) => field.handle), ...takenBy(this.#at.view)];
		const { title: label, handle: fieldset } = made;
		const field: RawField = { handle: unique(fieldset, taken), type: 'group', label, fieldset };
		const next = insertField(layout, field, section, before);
		this.#at.layout = next.layout;
		this.#at.selected = { kind: 'fields', keys: [next.key] };
		void this.#at.focusSetting('setting-label');
	};
}
