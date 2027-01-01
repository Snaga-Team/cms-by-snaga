import { labelOf } from '../../../blueprint-draft.ts';
import { cardsIn, FLAT, moveFields, tabOf, type Card } from '../blueprint-edit.ts';
import type { BuilderPlace } from './place.svelte.ts';

/** Where the fields go: before a card or to the end of the section. */
interface Moving {
	keys: string[];
	section: string;
	before: string | undefined;
	byKeyboard: boolean;
}

/** Fields on their way to another place, with the mouse or the keyboard. */
export class FieldMove {
	readonly #at: BuilderPlace;

	constructor(at: BuilderPlace) {
		this.#at = at;
	}

	moving = $state.raw<Moving>();
	/** The selected fields go together when the held one is among them. */
	readonly pick = (card: Card, byKeyboard: boolean) => {
		const chosen = this.#at.cards.map(({ key }) => key);
		const keys = chosen.includes(card.key) ? chosen : [card.key];
		const rest = cardsIn(this.#at.layout, card.field.section ?? FLAT);
		const index = rest.findIndex(({ key }) => key === card.key);
		const before = rest.slice(index).find(({ key }) => !keys.includes(key))?.key;
		this.moving = { keys, section: card.field.section ?? FLAT, before, byKeyboard };
	};
	readonly aim = (section: string, before: string | undefined) => {
		if (!this.moving) return;
		if (before !== undefined && this.moving.keys.includes(before)) return;
		if (this.moving.section === section && this.moving.before === before) return;
		this.moving = { ...this.moving, section, before };
	};
	/** Goes through all places of the open tab. */
	readonly step = (by: 1 | -1) => {
		if (!this.moving) return;
		const { keys, section, before } = this.moving;
		const places = this.#at.sections.flatMap(({ handle }) => [
			...cardsIn(this.#at.layout, handle)
				.filter(({ key }) => !keys.includes(key))
				.map(({ key }) => ({ section: handle, before: key as string | undefined })),
			{ section: handle, before: undefined },
		]);
		const at = places.findIndex((one) => one.section === section && one.before === before);
		const next = places[at + by];
		if (next) this.aim(next.section, next.before);
	};
	readonly drop = () => {
		if (!this.moving) return;
		const { keys, section, before } = this.moving;
		this.moving = undefined;
		this.#at.layout = moveFields(this.#at.layout, keys, section, before);
		const tab = tabOf(this.#at.layout, section)?.handle;
		if (tab !== undefined) this.#at.tab = tab;
	};
	cancelMove = () => (this.moving = undefined);
	/** For people who do not see the mark. */
	readonly spoken = $derived.by(() => {
		if (!this.moving?.byKeyboard) return '';
		const { section, before, keys } = this.moving;
		const labelFor = (key: string | undefined) => {
			const card = this.#at.layout.cards.find((one) => one.key === key);
			return card && labelOf(card.field);
		};
		const what = keys.length === 1 ? labelFor(keys[0]) : `${keys.length} fields`;
		const where = this.#at.sections.find(({ handle }) => handle === section)?.label;
		return `${what}: ${where}, ${before ? `before ${labelFor(before)}` : 'last'}. Arrows move, Enter drops, Escape cancels.`;
	});
}
