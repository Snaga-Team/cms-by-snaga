import { toast } from 'svelte-sonner';
import { type BlueprintDraft, type RawField, labelOf } from '../../../blueprint-draft.ts';
import type { FieldType } from '../../../field-types.ts';
import {
	addField,
	addSection,
	addTab,
	cardsIn,
	duplicateFields,
	FLAT,
	insertField,
	moveFields,
	patchField,
	removeFields,
	renameField,
	replaceField,
	retyped,
	setLabel,
	takenBy,
	type Card,
} from '../blueprint-edit.ts';
import type { BuilderPlace } from './place.svelte.ts';
import { type Problems, isPart } from './problems.svelte.ts';

/** Changes of fields, sections and tabs in the open place. */
export class FieldEdits {
	readonly #at: BuilderPlace;
	readonly #problems: Problems;

	constructor(at: BuilderPlace, problems: Problems) {
		this.#at = at;
		this.#problems = problems;
	}

	readonly patch = (key: string, patch: Partial<RawField>) => {
		const handle = this.#at.layout.cards.find((card) => card.key === key)?.field.handle;
		this.#at.layout = patchField(this.#at.layout, key, patch);
		this.#problems.forget(...Object.keys(patch).map((setting) => `${handle}.${setting}`));
	};
	readonly add = (type: FieldType, section: string) => {
		const { layout, key } = addField(this.#at.layout, type, section, this.#at.view);
		this.#at.layout = layout;
		this.#at.panel = 'settings';
		this.#at.selected = { kind: 'fields', keys: [key] };
		void this.#at.focusSetting('setting-label');
	};
	readonly duplicate = (keys: string[]) => {
		const { layout, keys: made } = duplicateFields(this.#at.layout, keys, this.#at.view);
		this.#at.layout = layout;
		this.#at.selected = { kind: 'fields', keys: made };
		void this.#at.focusCard(made[0]!);
	};
	readonly remove = (keys: string[]) => {
		const cards = this.#at.layout.cards.filter(({ key }) => keys.includes(key));
		if (this.removeProblem(cards)) return;
		const before = this.#at.layout;
		const { place } = this.#at;
		this.#at.layout = removeFields(this.#at.layout, keys);
		this.#at.selected = undefined;
		document.getElementById('canvas')?.focus();
		toast(cards.length === 1 ? `${labelOf(cards[0]!.field)} removed` : 'Fields removed', {
			description: `Save the ${this.#at.thing.toLowerCase()} to keep the change.`,
			action: {
				label: 'Undo',
				onClick: () => {
					if (place.join('/') !== this.#at.place.join('/') && !this.#at.open(place)) return;
					// Other edits made since stay.
					const gone = before.cards.filter(
						(card) =>
							keys.includes(card.key) && !this.#at.layout.cards.some((one) => one.key === card.key),
					);
					const next = { ...this.#at.layout, cards: [...this.#at.layout.cards] };
					const saved = this.#at.savedAt(this.#at.origin).map(({ handle }) => handle);
					for (const card of gone) {
						// After a save the file does not have it any more.
						const isSaved = card.saved !== undefined && saved.includes(card.saved);
						const back = { ...card, saved: isSaved ? card.saved : undefined };
						next.cards.splice(before.cards.indexOf(card), 0, back);
					}
					this.#at.layout = next;
				},
			},
		});
	};
	/** Why the fields stay. Undefined when they can be removed. */
	readonly removeProblem = (cards: Card[]): string | undefined => {
		const system = cards.find(this.#at.isSystem);
		return system && `${labelOf(system.field)} is protected: the CMS needs it.`;
	};
	/** Gives a saved field another handle. Its values move with it or stay where they are. */
	readonly rename = (card: Card, handle: string, leavesValues: boolean) => {
		const { layout } = this.#at;
		const next = renameField(layout, card.key, handle);
		this.#at.layout = {
			...next,
			cards: next.cards.map((one) =>
				one.key === card.key ? { ...one, leavesValues: leavesValues && handle !== one.saved } : one,
			),
		};
		this.#problems.forget(`${card.field.handle}.handle`, `${handle}.handle`);
		void this.#at.focusSetting('rename-field');
	};
	/** The whole draft as it would be with another type of the field. */
	readonly draftWith = (card: Card, type: FieldType): BlueprintDraft => {
		const next = retyped(card.field, type, this.#at.view);
		return this.#at.emitAll(replaceField(this.#at.layout, card.key, next))[0]!.draft;
	};
	readonly retype = (card: Card, type: FieldType) => {
		this.#at.layout = replaceField(
			this.#at.layout,
			card.key,
			retyped(card.field, type, this.#at.view),
		);
		const { handle } = card.field;
		this.#problems.errors = this.#problems.errors.filter(
			(error) => !isPart(error.handle, `${this.#at.prefix}${handle}`),
		);
		void this.#at.focusSetting('change-type');
	};
	/** Next to the field, which keeps its type and values. */
	readonly addSeparate = (card: Card, type: FieldType) => {
		const { section = FLAT } = card.field;
		const rest = cardsIn(this.#at.layout, section);
		const before = rest[rest.findIndex(({ key }) => key === card.key) + 1]?.key;
		const { layout, key } = addField(this.#at.layout, type, section, this.#at.view);
		const named = setLabel(layout, key, labelOf(card.field), takenBy(this.#at.view));
		this.#at.layout = moveFields(named, [key], section, before);
		this.#at.panel = 'settings';
		this.#at.selected = { kind: 'fields', keys: [key] };
		void this.#at.focusSetting('setting-label');
	};
	/** Why the type cannot be added here. */
	readonly typeProblem = (type: FieldType): string | undefined => {
		const { area, containers, taxonomies } = this.#at.view;
		if (area === 'taxonomies' && type !== 'text' && type !== 'textarea') {
			return 'A term has only Text and Textarea fields.';
		}
		if (type === 'visual_editor') {
			if (area !== 'collections' || this.#at.depth > 0) {
				return 'Only a collection has a Visual Editor, outside of its groups.';
			}
			if (!this.#at.file.system.includes('slug')) return 'Give the collection a route first.';
			if (this.#at.draft.fields.some((field) => field.type === type)) {
				return 'There is already a Visual Editor here.';
			}
		}
		if (type === 'assets' && containers.length === 0) return 'The site has no containers.';
		if (type === 'taxonomy' && taxonomies.length === 0) return 'Create a taxonomy first.';
		return type === 'group' || type === 'repeater' ? this.#at.depthProblem(1) : undefined;
	};
	readonly restore = (field: RawField, section: string) => {
		const { layout, key } = insertField(this.#at.layout, field, section);
		this.#at.layout = layout;
		this.#at.reveal(layout.cards.find((card) => card.key === key)!);
		void this.#at.focusSetting('setting-label');
	};
	readonly newSection = (tab: string) => {
		const { layout, handle } = addSection(this.#at.layout, tab);
		this.#at.layout = layout;
		this.#at.tab = tab;
		this.#at.selected = { kind: 'section', handle };
		void this.#at.focusSetting('section-label');
	};
	readonly newTab = () => {
		const { layout, handle } = addTab(this.#at.layout);
		this.#at.layout = layout;
		this.#at.tab = handle;
		this.#at.selected = { kind: 'tab', handle };
		void this.#at.focusSetting('tab-label');
	};
}
