import { tick } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';
import {
	arrange,
	copyNode,
	newNode,
	placeOn,
	placesNear,
	spotOf,
	unwrapping,
	wrapping,
	type Operation,
	type Place,
	type Side,
} from '../../arrangement.ts';
import type { Source } from '../../bindings.ts';
import { isSample, samplesOf } from '../../components.ts';
import {
	CHILDREN,
	elementsIn,
	isComposition,
	labelOfComponent,
	labelOfNode,
	nodeAt,
	own,
	partsOf,
	type CompositionNode,
} from '../../composition.ts';
import {
	arrangePage,
	nodesToArrange,
	restoreLayout,
	type Restoring,
} from '../../translated-page.ts';
import type { PageKey } from '../../preview/messages.ts';
import { editorsOf, elementOf, nodesOf, type ChosenElement, type EditorField } from './elements.ts';
import type { PageForm } from '../templates/template-form.svelte.ts';

export type StyleChange = Omit<Extract<Operation, { do: 'style' }>, 'do' | 'id'>;

/** What the person has copied. It can go to another page too. */
let copied = $state.raw<CompositionNode>();

/** Where the panel of new elements puts them. */
interface AddTarget {
	field: EditorField;
	place: Place;
	title: string;
}
/** What can be added: a component, or a shared section, which is a component with a choice made. */
export interface NewThing {
	component: string;
	section?: { handle: string; title: string };
}
type Thing = NewThing | { path: string };
export function nodeFor(field: EditorField, { component, section }: NewThing): CompositionNode {
	const node = newNode(field.components, component);
	return section ? { ...node, name: section.title, props: { section: section.handle } } : node;
}
interface Drag {
	field: EditorField;
	thing: Thing;
	label: string;
	/** Paths of what is moving, with everything inside. */
	branch: ReadonlySet<string>;
	/** Undefined: nowhere yet, or it does not fit there. */
	over?: { path: string | undefined; place: Place; side: Side } | undefined;
	refused?: string | undefined;
}
interface Removal {
	element: ChosenElement;
	/** Elements inside. */
	nested: number;
	translated: number;
	/** `Mark is editing Button · Label`. */
	busy: string[];
}

/** What the person does with the elements of a page: in the layers, on the canvas, in a menu. */
export class Structure {
	readonly #form: PageForm;
	readonly #mayDesign: boolean;
	readonly #select: (path: string | undefined) => void;
	readonly #key: string;

	/** Only for this person: the elements stay for everyone else and on the site. */
	readonly hidden = new SvelteSet<string>();
	/** The person's own protection from a slip of the hand. */
	readonly guarded = new SvelteSet<string>();

	/** Collection Lists that show their Empty slot on the canvas now. Nobody else sees it. */
	readonly emptied = new SvelteSet<string>();

	/** The panel of new elements. Without a target they go next to the chosen one. */
	adding = $state.raw<{ target?: AddTarget }>();
	/** A new text that is typed over as soon as the page shows it. */
	typing = $state<string>();
	drag = $state.raw<Drag>();
	renaming = $state<string>();
	/** Path of the element in a dialog. */
	moving = $state<string>();
	locking = $state<string>();
	/** Its component has changed or is gone. */
	mapping = $state<string>();
	removal = $state.raw<Removal>();

	constructor(
		form: PageForm,
		path: string,
		user: string,
		mayDesign: boolean,
		select: (path: string | undefined) => void,
	) {
		this.#form = form;
		this.#mayDesign = mayDesign;
		this.#select = select;
		this.#key = `snaga-layers:${user}:${path}`;
		try {
			const saved = JSON.parse(localStorage.getItem(this.#key) ?? '{}') as Record<string, unknown>;
			for (const name of ['hidden', 'guarded'] as const) {
				const paths = saved[name];
				if (Array.isArray(paths)) for (const one of paths) this[name].add(String(one));
			}
		} catch {
			// As if nothing was saved.
		}
	}
	#toggle(name: 'hidden' | 'guarded', path: string) {
		if (!this[name].delete(path)) this[name].add(path);
		const saved = { hidden: [...this.hidden], guarded: [...this.guarded] };
		localStorage.setItem(this.#key, JSON.stringify(saved));
	}
	toggleHidden = (path: string) => this.#toggle('hidden', path);
	toggleEmpty(path: string) {
		if (!this.emptied.delete(path)) this.emptied.add(path);
	}
	toggleGuard = (path: string) => this.#toggle('guarded', path);

	/** A translation can look different while its elements are those of the origin. */
	mayStyle = (field: EditorField | undefined): field is EditorField =>
		field !== undefined && this.#mayDesign && this.#form.mayEdit && !this.#form.isLocked(field);
	/** The layout of a translation is the one of the origin until it has its own. */
	mayArrange = (field: EditorField | undefined): field is EditorField =>
		this.mayStyle(field) && !this.#form.follows(field.handle);

	// ——— The layout of a translation ———

	/** The page in a dialog that gives it a layout of its own. */
	customizing = $state.raw<EditorField>();
	/** The same for the way back. */
	restoring = $state.raw<EditorField>();
	mayCustomize = (field: EditorField | undefined): field is EditorField =>
		this.mayStyle(field) &&
		this.#form.follows(field.handle) &&
		nodesOf(this.#form, field).length > 0;
	mayRestore = (field: EditorField | undefined): field is EditorField =>
		this.mayArrange(field) &&
		this.#form.isTranslation &&
		isComposition(this.#form.origin?.[field.handle]);
	/** Everything stays as it is on the screen, and the origin does not move it any more. */
	customize(field: EditorField) {
		this.customizing = undefined;
		if (!this.mayCustomize(field)) return;
		this.#form.set(field.handle, $state.snapshot(this.#form.shown[field.handle]));
	}
	restoringOf(field: EditorField): Restoring {
		const { handle, components } = field;
		const nodes = nodesOf(this.#form, field);
		const copied = elementsIn(nodes).flatMap(({ node }) =>
			Object.keys(node.props ?? {})
				.map((prop) => `${node.id}.${prop}`)
				.filter((name) => this.#form.isCopied(`${handle}.${name}`)),
		);
		return restoreLayout(components, nodes, this.#form.origin?.[handle], new Set(copied));
	}
	restore(field: EditorField) {
		this.restoring = undefined;
		if (!this.mayRestore(field)) return;
		this.#form.set(field.handle, $state.snapshot(this.restoringOf(field).value));
	}
	/** The field that new elements go to. */
	fieldNear = (path: string | undefined) =>
		elementOf(this.#form, path)?.field ?? editorsOf(this.#form)[0];
	#isGuarded = (field: EditorField) => (node: CompositionNode) =>
		this.guarded.has(`${field.handle}.${node.id}`);
	/** The one who has the element in their hands. */
	holderOf = (path: string) => this.#form.people.find(({ moving }) => moving === path);

	/** Why it is impossible. Nothing is changed. */
	problem(field: EditorField, operations: Operation[]): string | undefined {
		const nodes = nodesOf(this.#form, field);
		return arrange(field.components, nodes, operations, this.#isGuarded(field)).refused;
	}
	/** True when it is done. Otherwise the person hears why not. */
	#run(field: EditorField, operations: Operation[]): boolean {
		// Whether a translation can have it without a layout of its own, `arrange` knows.
		const isLocal = operations.every((one) => one.do === 'style' || one.do === 'remap');
		if (!(isLocal ? this.mayStyle(field) : this.mayArrange(field))) return false;
		const refused = this.#form.arrange(field.handle, operations, this.#isGuarded(field));
		if (refused !== undefined) {
			toast('The structure stayed as it was', { id: 'structure', description: refused });
		}
		return refused === undefined;
	}
	/** The layer gets the focus when the person works with the layers. */
	#choose(path: string | undefined) {
		const active = document.activeElement;
		const isHere =
			active === document.body ||
			active?.closest('[data-layers], [role=menu], [role=dialog]') != null;
		this.#select(path);
		if (isHere) this.focusLayer(path);
	}
	focusLayer = (path = '') =>
		void tick().then(() => document.getElementById(`layer-${path}`)?.focus());

	// ——— New elements ———

	/** The first place near the chosen element where the thing fits, or why there is none. */
	placeFor(
		field: EditorField,
		node: CompositionNode,
		selected: string | undefined,
	): { place: Place; refused?: undefined } | { refused: string } {
		const id = selected === undefined ? undefined : partsOf(selected).id;
		// The outermost place comes last, and its answer is about the thing, not about its neighbours.
		let last: string | undefined;
		for (const place of placesNear(nodesOf(this.#form, field), id)) {
			const refused = this.problem(field, [{ do: 'insert', node, to: place }]);
			if (refused === undefined) return { place };
			last = refused;
		}
		return { refused: last! };
	}
	/** Opens the panel for one place. */
	addTo(field: EditorField, place: Place) {
		const node = place.parent && nodeAt(nodesOf(this.#form, field), place.parent);
		const slot = node && own(field.components, node.component)?.slots[place.slot];
		const label = node && labelOfNode(field.components, node);
		const title =
			place.slot === CHILDREN || !slot
				? `Insert in ${label || 'the page'}`
				: `Add to ${slot.label}`;
		this.adding = { target: { field, place, title } };
	}
	/** Next to the element, or into it when it waits for its first one. */
	addAfter(path: string) {
		const chosen = elementOf(this.#form, path);
		if (!chosen || !this.mayArrange(chosen.field)) return;
		const { node, info, field } = chosen;
		const isWaiting = info && own(info.slots, CHILDREN) && !node.slots?.[CHILDREN]?.length;
		if (isWaiting) return this.addTo(field, { parent: node.id, slot: CHILDREN });
		const { parent, slot, below } = spotOf(nodesOf(this.#form, field), node.id)!;
		this.addTo(field, { parent, slot, before: below[0] });
	}
	addInside(path: string) {
		this.#select(path);
		this.addAfter(path);
	}
	add(field: EditorField, thing: NewThing, selected: string | undefined) {
		const node = nodeFor(field, thing);
		const target = this.adding?.target;
		const found = target
			? { place: target.place, refused: undefined }
			: this.placeFor(field, node, selected);
		if (found.refused !== undefined) {
			toast('The element was not added', { id: 'structure', description: found.refused });
			return;
		}
		if (!this.#run(field, [{ do: 'insert', node, to: found.place }])) return;
		this.adding = undefined;
		const path = `${field.handle}.${node.id}`;
		this.#select(path);
		this.focusLayer(path);
		this.typing = Object.keys(samplesOf(node.component)).length > 0 ? path : undefined;
	}

	// ——— One element ———

	rename(path: string, name: string) {
		const chosen = elementOf(this.#form, path);
		this.renaming = undefined;
		if (!chosen) return;
		const plain = labelOfComponent(chosen.field.components, chosen.node.component);
		const next = name.trim() === plain ? '' : name.trim();
		if (next !== (chosen.node.name ?? '')) {
			this.#run(chosen.field, [{ do: 'name', id: chosen.node.id, name: next }]);
		}
		this.focusLayer(path);
	}
	/** Takes the value of the property from `source`. Without one it has its own, `value` if given. */
	bind(path: string, prop: string, source: Source | undefined, value?: unknown) {
		const chosen = elementOf(this.#form, path);
		if (!chosen) return;
		const { id } = chosen.node;
		// The sample is not something to fall back to.
		if (source && isSample(chosen.node, prop)) value = null;
		this.#run(chosen.field, [
			{ do: 'bind', id, prop, ...(source && { source }), ...(value !== undefined && { value }) },
		]);
	}
	/** Values of its parts. All of them are one step for Undo. */
	style(path: string, changes: readonly StyleChange[]) {
		const chosen = elementOf(this.#form, path);
		if (!chosen || changes.length === 0) return;
		const { id } = chosen.node;
		this.#run(
			chosen.field,
			changes.map((change) => ({ do: 'style', id, ...change })),
		);
	}
	/** Shared classes of a part, together with values that move out of the element. */
	classes(path: string, part: string, classes: string[], changes: readonly StyleChange[] = []) {
		const chosen = elementOf(this.#form, path);
		if (!chosen) return;
		const { id } = chosen.node;
		this.#run(chosen.field, [
			{ do: 'classes', id, part, classes },
			...changes.map((change) => ({ do: 'style' as const, id, ...change })),
		]);
	}
	lock(path: string, locked: boolean) {
		const chosen = elementOf(this.#form, path);
		if (chosen) this.#run(chosen.field, [{ do: 'lock', id: chosen.node.id, locked }]);
	}
	/** What the elements say themselves: a translation has only its own texts and styles to move. */
	ownNodes = (field: EditorField): CompositionNode[] =>
		this.#form.follows(field.handle)
			? nodesToArrange(this.#form.values[field.handle], this.#form.origin?.[field.handle])
			: nodesOf(this.#form, field);
	/** Why the values cannot move so. Nothing is changed. */
	remapProblem(field: EditorField, operations: Operation[]): string | undefined {
		const { handle, components } = field;
		const { values, origin, isTranslation } = this.#form;
		const source = isTranslation ? { page: origin?.[handle] } : undefined;
		return arrangePage(components, values[handle], source, operations, this.#isGuarded(field))
			.refused;
	}
	remap(field: EditorField, operations: Operation[]): boolean {
		const isDone = this.#run(field, operations);
		if (isDone) this.mapping = undefined;
		return isDone;
	}
	#insertAfter({ field, node }: ChosenElement, added: CompositionNode) {
		const { parent, slot, below } = spotOf(nodesOf(this.#form, field), node.id)!;
		const to = { parent, slot, before: below[0] };
		if (this.#run(field, [{ do: 'insert', node: added, to }])) {
			this.#choose(`${field.handle}.${added.id}`);
		}
	}
	duplicate(path: string) {
		const chosen = elementOf(this.#form, path);
		if (chosen) this.#insertAfter(chosen, copyNode($state.snapshot(chosen.node)));
	}
	copy(path: string) {
		const chosen = elementOf(this.#form, path);
		if (!chosen) return;
		copied = $state.snapshot(chosen.node) as CompositionNode;
		toast(`${chosen.label} copied`, { id: 'structure' });
	}
	readonly hasCopied = $derived(copied !== undefined);
	paste(selected: string | undefined) {
		const field = this.fieldNear(selected);
		if (!copied || !this.mayArrange(field)) return;
		const node = copyNode(copied);
		const found = this.placeFor(field, node, selected);
		if (found.refused !== undefined) {
			toast('The element was not pasted', { id: 'structure', description: found.refused });
		} else if (this.#run(field, [{ do: 'insert', node, to: found.place }])) {
			this.#choose(`${field.handle}.${node.id}`);
		}
	}
	wrap(path: string, component: string) {
		const chosen = elementOf(this.#form, path);
		if (!chosen) return;
		const { field, node } = chosen;
		// Without defaults: only what is wrapped is inside.
		const { slots: _, ...wrapper } = newNode(field.components, component);
		if (this.#run(field, wrapping(nodesOf(this.#form, field), node.id, wrapper))) {
			this.#choose(`${field.handle}.${wrapper.id}`);
		}
	}
	unwrap(path: string) {
		const chosen = elementOf(this.#form, path);
		if (!chosen) return;
		const { field, node } = chosen;
		const [first] = Object.values(node.slots ?? {}).flat();
		if (this.#run(field, unwrapping(nodesOf(this.#form, field), node.id))) {
			this.#choose(first && `${field.handle}.${first.id}`);
		}
	}
	move(path: string, to: Place): boolean {
		const chosen = elementOf(this.#form, path);
		if (!chosen) return false;
		const isDone = this.#run(chosen.field, [{ do: 'move', id: chosen.node.id, to }]);
		if (isDone) this.#choose(path);
		return isDone;
	}

	/** At once when only the element itself goes away, and Undo brings it back. */
	async remove(path: string) {
		const chosen = elementOf(this.#form, path);
		if (!chosen || !this.mayArrange(chosen.field)) return;
		const { field, node } = chosen;
		const refused = this.problem(field, [{ do: 'remove', id: node.id }]);
		if (refused !== undefined) {
			toast(`${chosen.label} was not deleted`, { id: 'structure', description: refused });
			return;
		}
		const result = await this.#form.inside(path);
		const element = elementOf(this.#form, path);
		if (!element) return;
		if (!result.ok) {
			toast.error(`${chosen.label} was not deleted`, { description: result.message });
			return;
		}
		const inside = elementsIn([element.node]).map((one) => `${field.handle}.${one.node.id}`);
		const isInside = (at: string | undefined) =>
			at !== undefined && inside.some((one) => `${at}.`.startsWith(`${one}.`));
		const removal: Removal = {
			element,
			nested: inside.length - 1,
			translated: result.data.translations.reduce((sum, { fields }) => sum + fields, 0),
			busy: this.#form.people.flatMap(({ name, editing, moving }) => {
				if (isInside(moving)) return [`${name} is moving ${this.#form.labelOf(moving!)}.`];
				return isInside(editing) ? [`${name} is editing ${this.#form.labelOf(editing!)}.`] : [];
			}),
		};
		const isSimple = removal.nested + removal.translated + removal.busy.length === 0;
		if (isSimple) this.finishRemoval(removal);
		else this.removal = removal;
	}
	finishRemoval({ element }: Removal) {
		const { field, node, label } = element;
		const { parent, above, below } = spotOf(nodesOf(this.#form, field), node.id) ?? {
			above: [],
			below: [],
		};
		const next = below[0] ?? above.at(-1) ?? parent;
		this.removal = undefined;
		if (!this.#run(field, [{ do: 'remove', id: node.id }])) return;
		this.#choose(next && `${field.handle}.${next}`);
		toast(`${label} deleted`, {
			id: 'structure',
			action: { label: 'Undo', onClick: this.#form.undo },
		});
	}

	// ——— Dragging ———

	start(thing: Thing, selected: string | undefined): boolean {
		const chosen = 'path' in thing ? elementOf(this.#form, thing.path) : undefined;
		const field = chosen?.field ?? this.fieldNear(selected);
		if (!this.mayArrange(field)) return false;
		const label =
			'path' in thing
				? chosen?.label
				: (thing.section?.title ?? field.components[thing.component]?.label);
		if (label === undefined) return false;
		if (chosen && this.holderOf(chosen.path)) return false;
		const inside = chosen ? elementsIn([chosen.node]) : [];
		this.drag = {
			field,
			thing,
			label,
			branch: new Set(inside.map(({ node }) => `${field.handle}.${node.id}`)),
		};
		if (chosen) this.#form.carry(chosen.path);
		return true;
	}
	#operations({ thing, field }: Drag, to: Place): Operation[] {
		return 'path' in thing
			? [{ do: 'move', id: partsOf(thing.path).id!, to }]
			: [{ do: 'insert', node: nodeFor(field, thing), to }];
	}
	/** Shows whether the thing fits there. */
	aim(path: string | undefined, place: Place, side: Side): boolean {
		if (!this.drag) return false;
		const refused = this.problem(this.drag.field, this.#operations(this.drag, place));
		this.drag = {
			...this.drag,
			refused,
			over: refused === undefined ? { path, place, side } : undefined,
		};
		return refused === undefined;
	}
	/** The pointer is over an element. False when the thing does not fit there. */
	aimAt(path: string, part: number): boolean {
		if (!this.drag) return false;
		const { field } = this.drag;
		const at = partsOf(path);
		if (at.field !== field.handle || at.id === undefined) return false;
		const found = placeOn(field.components, nodesOf(this.#form, field), at.id, part);
		return found !== undefined && this.aim(path, found.place, found.side);
	}
	leave() {
		if (this.drag?.over) this.drag = { ...this.drag, over: undefined };
	}
	/** Checks the place again: others may have changed it since. */
	drop() {
		const { drag } = this;
		this.cancel();
		if (!drag?.over) return;
		const operations = this.#operations(drag, drag.over.place);
		if (!this.#run(drag.field, operations)) return;
		const [first] = operations;
		const id = first?.do === 'insert' ? first.node.id : first?.do === 'move' && first.id;
		this.#choose(`${drag.field.handle}.${id}`);
	}
	cancel = () => {
		this.drag = undefined;
		this.#form.carry(undefined);
	};

	// ——— Keys ———

	/** The same in the layers and on the canvas. True when the key is used. */
	press({ key, code, ctrl, meta, shift }: PageKey, path: string | undefined): boolean {
		const isLetter = (letter: string) => code === `Key${letter}` && !shift;
		const field = this.fieldNear(path);
		if (this.mayCustomize(field)) {
			// The person has begun to change the layout, so this is the moment to ask.
			const isAsked =
				ctrl || meta
					? (isLetter('V') && copied !== undefined) || (path !== undefined && isLetter('D'))
					: isLetter('A') || (path !== undefined && ['Delete', 'Backspace'].includes(key));
			if (isAsked) this.customizing = field;
			return isAsked;
		}
		if (!this.mayArrange(field)) return false;
		if (ctrl || meta) {
			if (isLetter('V') && copied) this.paste(path);
			else if (path !== undefined && isLetter('D')) this.duplicate(path);
			else if (path !== undefined && isLetter('C')) this.copy(path);
			else return false;
			return true;
		}
		if (isLetter('A')) this.adding = {};
		else if (path !== undefined && (key === 'Delete' || key === 'Backspace')) {
			void this.remove(path);
		} else return false;
		return true;
	}
}
