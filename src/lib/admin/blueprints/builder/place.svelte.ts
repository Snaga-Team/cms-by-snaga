import { tick } from 'svelte';
import { isNested, labelOf, type RawSection } from '../../../blueprint-draft.ts';
import { CONTENT } from '../../../field-types.ts';
import type { BlueprintView } from '../../../server/blueprints/blueprint-types.ts';
import type { UnusedValues } from '../../../server/blueprints/schema-changes-types.ts';
import {
	cardsIn,
	emit,
	FLAT,
	loadInside,
	patchField,
	putInside,
	settle,
	tabOf,
	type Card,
	type Layout,
} from '../blueprint-edit.ts';
import { WorkingCopy } from './working-copy.svelte.ts';

export type Panel = 'settings' | 'validation' | 'conditions';
type Selected =
	| { kind: 'fields'; keys: string[] }
	| { kind: 'section'; handle: string }
	| { kind: 'tab'; handle: string };

/** Where the person is: the open group and tab, and what is selected there. */
export class BuilderPlace extends WorkingCopy {
	tab = $state(this.#firstTab());
	selected = $state.raw<Selected>();
	panel = $state<Panel>('settings');

	#firstTab() {
		return this.layout.tabs[0]?.handle ?? FLAT;
	}
	/** Forgets where the person was and what was edited. */
	protected start(view: BlueprintView) {
		this.take(view);
		this.tab = this.#firstTab();
		this.selected = undefined;
	}

	/** Sections of the open tab. */
	readonly sections = $derived.by((): RawSection[] =>
		this.isFlat
			? [{ handle: FLAT, label: 'Fields' }]
			: (this.layout.tabs.find(({ handle }) => handle === this.tab)?.sections ?? []),
	);
	readonly cards = $derived.by(() => {
		const { selected } = this;
		if (selected?.kind !== 'fields') return [];
		return this.layout.cards.filter(({ key }) => selected.keys.includes(key));
	});
	/** Opens the fields of a group or a repeater. */
	enter(card: Card) {
		if (!isNested(card.field) || card.field.fieldset !== undefined) return;
		const place =
			this.origin && card.saved !== undefined ? [...this.origin, card.saved] : undefined;
		const saved = this.savedAt(place).map(({ handle }) => handle);
		this.trail = [...this.trail, { key: card.key, layout: this.layout, tab: this.tab }];
		this.layout = card.inside
			? { ...card.inside, title: labelOf(card.field) }
			: loadInside(card.field, saved);
		this.tab = CONTENT;
		this.selected = undefined;
		void tick().then(() => document.getElementById('canvas')?.focus());
	}
	/** Goes back until `depth` groups are open and selects the one that was left. */
	leave(depth = this.trail.length - 1) {
		if (depth >= this.trail.length) return;
		const step = this.trail[depth]!;
		// From the innermost one: each keeps what it knows about its fields.
		while (this.trail.length > depth) {
			const { key, layout } = this.trail.at(-1)!;
			const { draft, renamed } = emit(this.layout);
			const { cards } = this.layout;
			// New sections have their names now. The cards stay as they are.
			const inside = { ...settle(this.layout, renamed, []) };
			inside.cards = inside.cards.map((card, index) => ({
				...card,
				saved: cards[index]!.saved,
				leavesValues: cards[index]!.leavesValues,
				inside: cards[index]!.inside,
			}));
			const field = layout.cards.find((card) => card.key === key)!.field;
			const next = patchField(layout, key, putInside(field, draft));
			this.layout = {
				...next,
				cards: next.cards.map((card) => (card.key === key ? { ...card, inside } : card)),
			};
			this.trail = this.trail.slice(0, -1);
		}
		this.tab = step.tab;
		this.panel = 'settings';
		this.selected = { kind: 'fields', keys: [step.key] };
		void this.focusCard(step.key);
	}
	/** Opens groups by their handles. Stops at a fieldset: its fields are edited in it. */
	open(place: readonly string[]) {
		this.leave(0);
		for (const handle of place) {
			const card = this.layout.cards.find(({ field }) => field.handle === handle);
			if (!card || !isNested(card.field)) return false;
			if (card.field.fieldset !== undefined) {
				this.reveal(card);
				return false;
			}
			this.enter(card);
		}
		return true;
	}
	/** Opens the place of the field and selects it. Gives its card. */
	find(path: readonly string[], panel?: Panel): Card | undefined {
		if (this.open(path.slice(0, -1))) {
			const card = this.layout.cards.find(({ field }) => field.handle === path.at(-1));
			if (card) this.reveal(card, panel);
		}
		return this.cards[0];
	}
	/** Opens the group with the values. False: a fieldset keeps its fields. */
	openUnused = ({ path }: UnusedValues) => this.open(this.nowAt(path.split('/').slice(0, -1)));
	#order = () => this.sections.flatMap(({ handle }) => cardsIn(this.layout, handle));
	/** Shift selects a range, Ctrl or Cmd adds one or takes it out. */
	choose(key: string, { shiftKey = false, ctrlKey = false, metaKey = false } = {}) {
		const keys = this.selected?.kind === 'fields' ? this.selected.keys : [];
		if (shiftKey && keys.length > 0) {
			const order = this.#order().map((card) => card.key);
			const [from, to] = [order.indexOf(keys[0]!), order.indexOf(key)].sort((a, b) => a - b);
			const range = order.slice(Math.max(from!, 0), to! + 1);
			// The first one stays the start of the next range.
			this.selected = { kind: 'fields', keys: [...new Set([keys[0]!, ...range])] };
			return;
		}
		if (ctrlKey || metaKey) {
			const next = keys.includes(key) ? keys.filter((one) => one !== key) : [...keys, key];
			this.selected = next.length > 0 ? { kind: 'fields', keys: next } : undefined;
			return;
		}
		this.selected = { kind: 'fields', keys: [key] };
	}
	clear = () => (this.selected = undefined);
	openTab(tab: string) {
		this.tab = tab;
		this.selected = undefined;
	}
	/** Opens the place of the field and selects it. */
	reveal(card: Card, panel: Panel = 'settings') {
		this.tab = tabOf(this.layout, card.field.section ?? FLAT)?.handle ?? FLAT;
		this.panel = panel;
		this.selected = { kind: 'fields', keys: [card.key] };
	}
	async focusSetting(id: string) {
		await tick();
		const control = document.getElementById(id);
		control?.focus();
		if (control instanceof HTMLInputElement) control.select();
	}
	focusCard = async (key: string) => {
		await tick();
		document.getElementById(`card-${key}`)?.focus();
	};
	/** After a save. `levels`: what was sent, from the blueprint to the place that was open then. */
	accept(file: BlueprintView, levels: ReturnType<typeof emit>[], place: readonly string[]) {
		// Another group may be open by now. Its fields keep what they are until it opens again.
		const isHere = (at: number) =>
			place.slice(0, at).join('/') === this.place.slice(0, at).join('/') &&
			at <= Math.min(place.length, this.trail.length);
		this.saved = levels[0]!.draft;
		this.file = file;
		const now = this.place;
		const settled = (layout: Layout, tab: string, at: number) => {
			const renamed = isHere(at) ? levels[at]!.renamed : new Map<string, string>();
			const handles = this.savedAt(now.slice(0, at)).map(({ handle }) => handle);
			return { layout: settle(layout, renamed, handles), tab: renamed.get(tab) ?? tab };
		};
		const depth = this.trail.length;
		this.trail = this.trail.map((step, at) => ({ ...step, ...settled(step.layout, step.tab, at) }));
		Object.assign(this, settled(this.layout, this.tab, depth));
		const { selected } = this;
		if ((selected?.kind === 'section' || selected?.kind === 'tab') && isHere(depth)) {
			const { kind, handle } = selected;
			this.selected = { kind, handle: levels[depth]!.renamed.get(handle) ?? handle };
		}
	}
}
