import { tick } from 'svelte';
import { toast } from 'svelte-sonner';
import type { BlueprintDraft, RawField, RawFieldset, RawSection } from '../../blueprint-draft.ts';
import { detach, isNested, labelOf, levelsIn } from '../../blueprint-draft.ts';
import { CONTENT, type FieldType } from '../../field-types.ts';
import type { BlueprintView } from '../../server/blueprints/blueprint-types.ts';
import type { Move } from '../../server/blueprints/schema-changes.ts';
import type { UnusedValues } from '../../server/blueprints/schema-changes-types.ts';
import { api, type ApiResult, type FieldError } from '../api.ts';
import {
	addField,
	addSection,
	addTab,
	cardsIn,
	depthProblem,
	duplicateFields,
	emit,
	fieldsetIn,
	FLAT,
	handleProblem,
	insertField,
	load,
	loadInside,
	loopProblem,
	moveFields,
	movesOf,
	patchField,
	putInside,
	removeFields,
	renameField,
	replaceField,
	retyped,
	sameDraft,
	setLabel,
	settle,
	tabOf,
	takenBy,
	unique,
	type Card,
	type Layout,
} from './blueprint-edit.ts';
import { usesOf } from './blueprint-place.ts';

export type Panel = 'settings' | 'validation' | 'conditions';
type Selected =
	| { kind: 'fields'; keys: string[] }
	| { kind: 'section'; handle: string }
	| { kind: 'tab'; handle: string };
/** An open group or repeater: what to come back to. */
interface Step {
	/** Of its card in `layout`. */
	key: string;
	layout: Layout;
	tab: string;
}
/** Where the fields go: before a card or to the end of the section. */
interface Moving {
	keys: string[];
	section: string;
	before: string | undefined;
	byKeyboard: boolean;
}

const checks = new Set([
	'required',
	'min',
	'max',
	'min_length',
	'max_length',
	'pattern',
	'format',
	'unique',
	'error',
	'integer',
	'precision',
]);
const SECTION = 'section:';
const isPart = (handle: string, start: string) =>
	handle.startsWith(`${start}.`) || handle.startsWith(`${start}/`);

/** A blueprint that a person edits. Nothing reaches the file before Save. */
export class Builder {
	readonly path: `blueprints/${string}/${string}`;
	/** The blueprint as the server gave it. */
	file = $state.raw<BlueprintView>()!;
	/** Groups and repeaters from the blueprint to the open one. */
	trail = $state.raw<Step[]>([]);
	/** Fields of the open place. */
	layout = $state.raw<Layout>()!;
	#saved = $state.raw<BlueprintDraft>()!;
	tab = $state('');
	selected = $state.raw<Selected>();
	panel = $state<Panel>('settings');
	saving = $state(false);
	errors = $state.raw<FieldError[]>([]);
	failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();
	/** The file changed after it was opened here. */
	conflict = $state(false);
	moving = $state.raw<Moving>();
	/** Saved content changes with the blueprint, so the person looks first. */
	reviewing = $state<'first' | 'again'>();

	constructor(view: BlueprintView) {
		this.path = `blueprints/${view.area}/${view.owner}`;
		this.reset(view);
	}
	/** Forgets the edits. */
	reset(view: BlueprintView) {
		this.file = view;
		this.trail = [];
		this.layout = load(view.draft);
		this.#saved = emit(this.layout).draft;
		this.tab = this.layout.tabs[0]?.handle ?? FLAT;
		this.selected = undefined;
		this.errors = [];
		this.failure = undefined;
		this.conflict = false;
		this.reviewing = undefined;
	}

	readonly isFieldset = $derived(this.file.area === 'fieldsets');
	readonly thing = $derived(this.isFieldset ? 'Fieldset' : 'Blueprint');
	/** Handles of the open groups. */
	readonly place = $derived(
		this.trail.map(
			({ key, layout }) => layout.cards.find((card) => card.key === key)!.field.handle,
		),
	);
	/** Names of nested fields in errors start with it. */
	readonly #prefix = $derived(this.place.map((handle) => `${handle}/`).join(''));
	/** Handles of the open groups in the file. Undefined when it has no values for this place. */
	readonly #origin = $derived.by((): string[] | undefined => {
		const steps = this.trail.map(({ key, layout }) =>
			layout.cards.find((card) => card.key === key)!,
		);
		const isNew = steps.some(
			({ saved, leavesValues, field }) =>
				saved === undefined || (leavesValues && saved !== field.handle),
		);
		return isNew ? undefined : steps.map(({ saved }) => saved!);
	});
	/** The group or the repeater that is open. */
	readonly parent = $derived.by(() => {
		const step = this.trail.at(-1);
		return step?.layout.cards.find(({ key }) => key === step.key)?.field;
	});
	/** Levels above the open fields. A fieldset takes one where it is used. */
	readonly depth = $derived(this.trail.length + (this.isFieldset ? 1 : 0));
	/** What the file says about the open place. */
	readonly view = $derived.by(() => {
		const { file } = this;
		const isNested = this.trail.length > 0;
		const start = this.#origin?.map((handle) => `${handle}/`).join('');
		/** The name in this place, or undefined for a field of another one. */
		const here = (path: string) => {
			if (start === undefined || !path.startsWith(start)) return undefined;
			const name = path.slice(start.length);
			return name.includes('/') ? undefined : name;
		};
		return {
			...file,
			/** Of a group, a repeater or a fieldset: some settings work only in the entry itself. */
			isInside: isNested || this.isFieldset,
			system: isNested ? [] : file.system,
			reserved: isNested ? file.reservedInside : file.reserved,
			unused: file.unused.flatMap((one) => {
				const path = here(one.path);
				return path === undefined ? [] : [{ ...one, path }];
			}),
			used: new Map(
				Object.entries(file.used).flatMap(([path, uses]) => {
					const handle = here(path);
					return handle === undefined ? [] : [[handle, uses] as const];
				}),
			),
			unknown: file.unknown.flatMap((one) => {
				const handle = here(one.handle);
				return handle === undefined ? [] : [{ ...one, handle }];
			}),
		};
	});

	/** From the open place out to the blueprint. The first level is the blueprint. */
	#emitAll(layout = this.layout) {
		const emitted = emit(layout);
		const levels = [emitted];
		for (const { key, layout } of this.trail.toReversed()) {
			const field = layout.cards.find((card) => card.key === key)!.field;
			const inside = putInside(field, levels[0]!.draft);
			levels.unshift(emit(patchField(layout, key, inside)));
		}
		return levels;
	}
	readonly draft = $derived.by(() => this.#emitAll()[0]!.draft);
	/** Fields with another handle than in the file, and what happens to their values. */
	readonly moves = $derived.by((): Move[] =>
		movesOf([
			...this.trail.map(({ layout, key }) => ({ layout, open: key })),
			{ layout: this.layout },
		]),
	);
	/** Of the blueprint, also while a group is open. */
	readonly title = $derived((this.trail[0]?.layout ?? this.layout).title);
	setTitle = (title: string) => (this.layout = { ...this.layout, title });

	/** Fields that the file has at the place, also those of a fieldset. `place`: handles of the file. */
	#savedAt(place: readonly string[] | undefined): RawField[] {
		if (!place) return [];
		let { fields } = this.#saved;
		for (const handle of place) {
			const field = fields.find((one) => one.handle === handle);
			fields =
				(field?.fieldset === undefined ? field : fieldsetIn(this.file.fieldsets, field.fieldset))
					?.fields ?? [];
		}
		return fields;
	}
	/** Opens the fields of a group or a repeater. */
	enter(card: Card) {
		if (!isNested(card.field) || card.field.fieldset !== undefined) return;
		const place =
			this.#origin && card.saved !== undefined ? [...this.#origin, card.saved] : undefined;
		const saved = this.#savedAt(place).map(({ handle }) => handle);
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
	/** `Billing / City` for `billing/city.label`. */
	nameOf(error: string): string {
		let { fields } = this.draft;
		const names: string[] = [];
		for (const part of error.split('.')[0]!.split('/')) {
			const field = fields.find(({ handle }) => handle === part);
			if (!field) break;
			names.push(labelOf(field));
			fields = field.fields ?? [];
		}
		return names.join(' / ');
	}

	readonly dirty = $derived(this.moves.length > 0 || !sameDraft(this.draft, this.#saved));
	readonly mayEdit = $derived(this.file.mayManage);
	readonly isFlat = $derived(this.layout.tabs.length === 0);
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
	readonly loop = $derived.by(() => loopProblem(this.layout, this.view.system));

	isSystem = ({ saved }: Card) => saved !== undefined && this.view.system.includes(saved);
	/** How many entries, terms or locales have a value in it. */
	usesOf = ({ saved }: Card) => (saved === undefined ? 0 : (this.view.used.get(saved) ?? 0));
	/** `34 entries`. */
	amount = (uses: number) =>
		this.file.area === 'fieldsets'
			? `${uses} saved ${uses === 1 ? 'item' : 'items'}`
			: usesOf(this.file.area, this.file.owner, uses);

	/** Why the fields stay. Undefined when they can be removed. */
	removeProblem(cards: Card[]): string | undefined {
		const system = cards.find(this.isSystem);
		return system && `${labelOf(system.field)} is protected: the CMS needs it.`;
	}

	/** Errors of the open place and of what is inside it. */
	readonly #here = $derived(
		this.errors
			.filter(({ handle }) => handle.startsWith(this.#prefix))
			.map((error) => ({ ...error, handle: error.handle.slice(this.#prefix.length) })),
	);
	/** The messages were about the earlier values. */
	forget(...settings: string[]) {
		const changed = settings.map((one) => `${this.#prefix}${one}`);
		this.errors = this.errors.filter(
			({ handle }) => !changed.some((one) => handle === one || handle.startsWith(`${one}.`)),
		);
	}
	problemOf = (card: Card) => handleProblem(this.layout, card, this.view);
	errorOf = (handle: string, setting: string) =>
		this.#here.find((error) => error.handle === `${handle}.${setting}`)?.message ??
		// Such as an option without a label.
		this.#here.find((error) => error.handle.startsWith(`${handle}.${setting}.`))?.message;
	/** For a mark on the card. */
	hasError = (card: Card) =>
		this.#here.some(({ handle }) => isPart(handle, card.field.handle)) ||
		this.problemOf(card) !== undefined ||
		(this.loop?.handles.includes(card.field.handle) ?? false);
	readonly #sectionErrors = $derived(this.#here.filter(({ handle }) => handle.startsWith(SECTION)));
	sectionError = (handle: string) =>
		this.#sectionErrors.find((error) => error.handle.startsWith(`${SECTION}${handle}.`))?.message;

	patch(key: string, patch: Partial<RawField>) {
		const handle = this.layout.cards.find((card) => card.key === key)?.field.handle;
		this.layout = patchField(this.layout, key, patch);
		this.forget(...Object.keys(patch).map((setting) => `${handle}.${setting}`));
	}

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

	add(type: FieldType, section: string) {
		const { layout, key } = addField(this.layout, type, section, this.view);
		this.layout = layout;
		this.panel = 'settings';
		this.selected = { kind: 'fields', keys: [key] };
		void this.focusSetting('setting-label');
	}
	duplicate(keys: string[]) {
		const { layout, keys: made } = duplicateFields(this.layout, keys, this.view);
		this.layout = layout;
		this.selected = { kind: 'fields', keys: made };
		void this.focusCard(made[0]!);
	}
	remove(keys: string[]) {
		const cards = this.layout.cards.filter(({ key }) => keys.includes(key));
		if (this.removeProblem(cards)) return;
		const before = this.layout;
		const { place } = this;
		this.layout = removeFields(this.layout, keys);
		this.selected = undefined;
		document.getElementById('canvas')?.focus();
		toast(cards.length === 1 ? `${labelOf(cards[0]!.field)} removed` : 'Fields removed', {
			description: `Save the ${this.thing.toLowerCase()} to keep the change.`,
			action: {
				label: 'Undo',
				onClick: () => {
					if (place.join('/') !== this.place.join('/') && !this.open(place)) return;
					// Other edits made since stay.
					const gone = before.cards.filter(
						(card) =>
							keys.includes(card.key) && !this.layout.cards.some((one) => one.key === card.key),
					);
					const next = { ...this.layout, cards: [...this.layout.cards] };
					const saved = this.#savedAt(this.#origin).map(({ handle }) => handle);
					for (const card of gone) {
						// After a save the file does not have it any more.
						const isSaved = card.saved !== undefined && saved.includes(card.saved);
						const back = { ...card, saved: isSaved ? card.saved : undefined };
						next.cards.splice(before.cards.indexOf(card), 0, back);
					}
					this.layout = next;
				},
			},
		});
	}
	/** Gives a saved field another handle. Its values move with it or stay where they are. */
	rename(card: Card, handle: string, leavesValues: boolean) {
		if (this.saving) return;
		const { layout } = this;
		const next = renameField(layout, card.key, handle);
		this.layout = {
			...next,
			cards: next.cards.map((one) =>
				one.key === card.key ? { ...one, leavesValues: leavesValues && handle !== one.saved } : one,
			),
		};
		this.forget(`${card.field.handle}.handle`, `${handle}.handle`);
		void this.focusSetting('rename-field');
	}
	/** The whole draft as it would be with another type of the field. */
	draftWith(card: Card, type: FieldType): BlueprintDraft {
		const next = retyped(card.field, type, this.view);
		return this.#emitAll(replaceField(this.layout, card.key, next))[0]!.draft;
	}
	retype(card: Card, type: FieldType) {
		this.layout = replaceField(this.layout, card.key, retyped(card.field, type, this.view));
		const { handle } = card.field;
		this.errors = this.errors.filter((error) => !isPart(error.handle, `${this.#prefix}${handle}`));
		void this.focusSetting('change-type');
	}
	/** Next to the field, which keeps its type and values. */
	addSeparate(card: Card, type: FieldType) {
		const { section = FLAT } = card.field;
		const rest = cardsIn(this.layout, section);
		const before = rest[rest.findIndex(({ key }) => key === card.key) + 1]?.key;
		const { layout, key } = addField(this.layout, type, section, this.view);
		const named = setLabel(layout, key, labelOf(card.field), takenBy(this.view));
		this.layout = moveFields(named, [key], section, before);
		this.panel = 'settings';
		this.selected = { kind: 'fields', keys: [key] };
		void this.focusSetting('setting-label');
	}
	/** Why the type cannot be added here. */
	typeProblem(type: FieldType): string | undefined {
		const { area, containers, taxonomies } = this.view;
		if (area === 'taxonomies' && type !== 'text' && type !== 'textarea') {
			return 'A term has only Text and Textarea fields.';
		}
		if (type === 'visual_editor') {
			if (area !== 'collections' || this.depth > 0) {
				return 'Only a collection has a Visual Editor, outside of its groups.';
			}
			if (!this.file.system.includes('slug')) return 'Give the collection a route first.';
			if (this.draft.fields.some((field) => field.type === type)) {
				return 'There is already a Visual Editor here.';
			}
		}
		if (type === 'assets' && containers.length === 0) return 'The site has no containers.';
		if (type === 'taxonomy' && taxonomies.length === 0) return 'Create a taxonomy first.';
		return type === 'group' || type === 'repeater' ? this.depthProblem(1) : undefined;
	}

	/** Where the values of the file are in the working copy. */
	#nowAt = (path: readonly string[]) =>
		path.map((handle, index) => {
			const from = path.slice(0, index + 1).join('/');
			return this.moves.find((move) => move.from === from)?.to ?? handle;
		});
	/** Values without a field, also in the working copy. */
	readonly unused = $derived.by(() =>
		this.file.unused.filter(({ path }) => {
			const parts = path.split('/');
			let { fields } = this.draft;
			for (const handle of this.#nowAt(parts.slice(0, -1))) {
				const field = fields.find((one) => one.handle === handle);
				if (!field) return false;
				fields =
					(field.fieldset === undefined ? field : this.#fieldset(field.fieldset))?.fields ?? [];
			}
			return !fields.some(({ handle }) => handle === parts.at(-1));
		}),
	);
	/** Opens the group with the values. False: a fieldset keeps its fields. */
	openUnused = ({ path }: UnusedValues) => this.open(this.#nowAt(path.split('/').slice(0, -1)));
	restore(field: RawField, section: string) {
		const { layout, key } = insertField(this.layout, field, section);
		this.layout = layout;
		this.reveal(layout.cards.find((card) => card.key === key)!);
		void this.focusSetting('setting-label');
	}

	/** Why something with so many levels of its own does not fit here. */
	depthProblem = (levels: number) => depthProblem(this.depth, levels);
	#fieldset = (handle: string) => fieldsetIn(this.file.fieldsets, handle);
	fieldsetOf = ({ field }: Card) =>
		field.fieldset === undefined ? undefined : this.#fieldset(field.fieldset);
	/** Puts the fieldset under a name of its own, or gives its fields to an empty group. */
	insertFieldset(
		{ handle: fieldset, title }: RawFieldset,
		target: { section: string; handle: string } | { key: string },
	) {
		if ('key' in target) {
			this.patch(target.key, { fieldset, fields: undefined, sections: undefined });
			return void this.focusSetting('linked-fieldset');
		}
		const { section, handle } = target;
		const field: RawField = { handle, type: 'group', label: title, fieldset };
		const { layout, key } = insertField(this.layout, field, section);
		this.layout = layout;
		this.panel = 'settings';
		this.selected = { kind: 'fields', keys: [key] };
		void this.focusSetting('setting-label');
	}
	/** The fields become its own, with the same handles. */
	detach(card: Card) {
		const source = this.fieldsetOf(card);
		if (!source) return;
		const { fields, sections } = detach(card.field, source);
		this.patch(card.key, { fieldset: undefined, fields, sections });
		void this.focusSetting('edit-fields');
	}

	/** A group of its own gives its fields: then no path changes. */
	#isWhole = (cards: Card[]) =>
		cards.length === 1 && isNested(cards[0]!.field) && cards[0]!.field.fieldset === undefined;
	/** Why the fields cannot become a fieldset. */
	shareProblem(cards: Card[]): string | undefined {
		if (this.#isWhole(cards)) {
			const start = [...(this.#origin ?? []), `${cards[0]!.saved}/`].join('/');
			const isRenamed = this.moves.some(({ from }) => from.startsWith(start));
			return isRenamed ? 'Save the new handles of its fields first.' : undefined;
		}
		const system = cards.find(this.isSystem);
		if (system) return `${labelOf(system.field)} is protected: the CMS needs it.`;
		const used = cards.find((card) => this.usesOf(card) > 0);
		if (used) {
			return `${labelOf(used.field)} has saved values, and a fieldset would change their paths. Only fields without values can be shared like this.`;
		}
		const levels = levelsIn(
			cards.map(({ field }) => field),
			this.#fieldset,
		);
		return this.depthProblem(1 + levels);
	}
	/** What goes to the new fieldset. */
	shared(cards: Card[]): Pick<RawFieldset, 'fields' | 'sections'> {
		if (this.#isWhole(cards)) {
			const { fields = [], sections } = cards[0]!.field;
			return { fields, ...(sections && { sections }) };
		}
		return { fields: cards.map(({ field: { section: _, ...field } }) => field as RawField) };
	}
	/** After the file was made: the fields give their place to it. */
	replaceShared(cards: Card[], made: RawFieldset) {
		this.file = {
			...this.file,
			fieldsets: [...this.file.fieldsets, made].sort((a, b) =>
				a.title.localeCompare(b.title, 'en'),
			),
		};
		if (this.#isWhole(cards)) return this.insertFieldset(made, { key: cards[0]!.key });
		const keys = cards.map(({ key }) => key);
		const { section = FLAT } = cards[0]!.field;
		const rest = cardsIn(this.layout, section);
		const before = rest
			.slice(rest.findIndex(({ key }) => key === keys[0]))
			.find(({ key }) => !keys.includes(key))?.key;
		const layout = removeFields(this.layout, keys);
		const taken = [...layout.cards.map(({ field }) => field.handle), ...takenBy(this.view)];
		const { title: label, handle: fieldset } = made;
		const field: RawField = { handle: unique(fieldset, taken), type: 'group', label, fieldset };
		const next = insertField(layout, field, section, before);
		this.layout = next.layout;
		this.selected = { kind: 'fields', keys: [next.key] };
		void this.focusSetting('setting-label');
	}

	newSection(tab: string) {
		const { layout, handle } = addSection(this.layout, tab);
		this.layout = layout;
		this.tab = tab;
		this.selected = { kind: 'section', handle };
		void this.focusSetting('section-label');
	}
	newTab() {
		const { layout, handle } = addTab(this.layout);
		this.layout = layout;
		this.tab = handle;
		this.selected = { kind: 'tab', handle };
		void this.focusSetting('tab-label');
	}

	/** The selected fields go together when the held one is among them. */
	pick(card: Card, byKeyboard: boolean) {
		const chosen = this.cards.map(({ key }) => key);
		const keys = chosen.includes(card.key) ? chosen : [card.key];
		const rest = cardsIn(this.layout, card.field.section ?? FLAT);
		const index = rest.findIndex(({ key }) => key === card.key);
		const before = rest.slice(index).find(({ key }) => !keys.includes(key))?.key;
		this.moving = { keys, section: card.field.section ?? FLAT, before, byKeyboard };
	}
	aim(section: string, before: string | undefined) {
		if (!this.moving) return;
		if (before !== undefined && this.moving.keys.includes(before)) return;
		if (this.moving.section === section && this.moving.before === before) return;
		this.moving = { ...this.moving, section, before };
	}
	/** Goes through all places of the open tab. */
	step(by: 1 | -1) {
		if (!this.moving) return;
		const { keys, section, before } = this.moving;
		const places = this.sections.flatMap(({ handle }) => [
			...cardsIn(this.layout, handle)
				.filter(({ key }) => !keys.includes(key))
				.map(({ key }) => ({ section: handle, before: key as string | undefined })),
			{ section: handle, before: undefined },
		]);
		const at = places.findIndex((one) => one.section === section && one.before === before);
		const next = places[at + by];
		if (next) this.aim(next.section, next.before);
	}
	drop() {
		if (!this.moving) return;
		const { keys, section, before } = this.moving;
		this.moving = undefined;
		this.layout = moveFields(this.layout, keys, section, before);
		const tab = tabOf(this.layout, section)?.handle;
		if (tab !== undefined) this.tab = tab;
	}
	cancelMove = () => (this.moving = undefined);
	/** For people who do not see the mark. */
	readonly spoken = $derived.by(() => {
		if (!this.moving?.byKeyboard) return '';
		const { section, before, keys } = this.moving;
		const labelFor = (key: string | undefined) => {
			const card = this.layout.cards.find((one) => one.key === key);
			return card && labelOf(card.field);
		};
		const what = keys.length === 1 ? labelFor(keys[0]) : `${keys.length} fields`;
		const where = this.sections.find(({ handle }) => handle === section)?.label;
		return `${what}: ${where}, ${before ? `before ${labelFor(before)}` : 'last'}. Arrows move, Enter drops, Escape cancels.`;
	});

	#showError(found: FieldError[]) {
		const first = found[0];
		if (!first) return;
		const path = first.handle.split('/');
		const last = path.pop()!;
		if (last.startsWith(SECTION)) {
			const handle = last.slice(SECTION.length).split('.')[0]!;
			if (!this.open(path)) return;
			this.tab = tabOf(this.layout, handle)?.handle ?? this.tab;
			this.selected = { kind: 'section', handle };
			return;
		}
		const [handle = '', setting = ''] = last.split('.');
		const card = this.find([...path, handle]);
		if (!card) return;
		if (setting === 'conditions') this.panel = 'conditions';
		else if (
			checks.has(setting) &&
			!(card.field.type === 'repeater' && /^m(in|ax)$/.test(setting))
		) {
			this.panel = 'validation';
		}
		void this.focusSetting(`setting-${setting}`);
	}

	/** `reviewed`: of the check that the person saw. */
	async save(reviewed?: string): Promise<boolean> {
		if (!this.mayEdit || this.saving || this.conflict) return false;
		if (!this.dirty) return true;
		const wrong = this.layout.cards.find((card) => this.problemOf(card));
		if (wrong) {
			this.reveal(wrong);
			void this.focusSetting('setting-handle');
			return false;
		}
		this.saving = true;
		this.failure = undefined;
		const levels = this.#emitAll();
		const { place } = this;
		const { draft } = levels[0]!;
		const result = await api('PUT', this.path, {
			draft,
			seen: this.file.seen,
			moves: this.moves,
			reviewed,
		});
		this.saving = false;
		if (result.ok) {
			// Another group may be open by now. Its fields keep what they are until it opens again.
			const isHere = (at: number) =>
				place.slice(0, at).join('/') === this.place.slice(0, at).join('/') &&
				at <= Math.min(place.length, this.trail.length);
			this.#saved = draft;
			this.file = result.data;
			const now = this.place;
			const settled = (layout: Layout, tab: string, at: number) => {
				const renamed = isHere(at) ? levels[at]!.renamed : new Map<string, string>();
				const handles = this.#savedAt(now.slice(0, at)).map(({ handle }) => handle);
				return { layout: settle(layout, renamed, handles), tab: renamed.get(tab) ?? tab };
			};
			const depth = this.trail.length;
			this.trail = this.trail.map((step, at) => ({
				...step,
				...settled(step.layout, step.tab, at),
			}));
			Object.assign(this, settled(this.layout, this.tab, depth));
			const { selected } = this;
			if ((selected?.kind === 'section' || selected?.kind === 'tab') && isHere(depth)) {
				const { kind, handle } = selected;
				this.selected = { kind, handle: levels[depth]!.renamed.get(handle) ?? handle };
			}
			this.errors = [];
			toast.success(`${this.thing} saved`);
			return true;
		}
		if (result.status === 409) {
			const { error } = result.details as { error?: string };
			if (error === 'review') this.reviewing = reviewed === undefined ? 'first' : 'again';
			else this.conflict = true;
			return false;
		}
		// New sections have their own names here until they are saved.
		this.errors = result.errors.map(({ handle, message }) => {
			const path = handle.split('/');
			const last = path.pop()!;
			const isOpen = path.every((one, at) => one === place[at]);
			if (!last.startsWith(SECTION) || !isOpen) return { handle, message };
			const [name = '', ...rest] = last.slice(SECTION.length).split('.');
			const { renamed } = levels[path.length]!;
			const own = [...renamed].find(([, there]) => there === name)?.[0] ?? name;
			return { handle: [...path, [`${SECTION}${own}`, ...rest].join('.')].join('/'), message };
		});
		this.failure = result;
		this.#showError(this.errors);
		return false;
	}
}
