import { toast } from 'svelte-sonner';
import { clashIn, wayBack, type Change, type Operation } from '../../../arrangement.ts';
import { isComposition, own, partsOf, readPath, writePath } from '../../../composition.ts';
import { same, showValue } from '../../../merge.ts';
import { labelOfProperty } from '../../../style-properties.ts';
import { nodesToArrange } from '../../../translated-page.ts';
import type { DraftForm } from '../../content/draft-form.svelte.ts';
import { componentsOf } from './page-edits.ts';
import { PAUSE, type Texts } from './texts.svelte.ts';

/** One notification about an edit that did not happen as asked, the last one. */
export const MOVE = 'field-changed';
export const OFFLINE = 'The structure can be changed when the connection is back';

/** One edit in the history of this person. The history of a text itself is in Yjs. */
type Step = { handle: string; at: number } & (
	| { kind: 'text' }
	| { kind: 'value'; before: unknown; after: unknown }
	/** `id`: of the arrangement. */
	| { kind: 'arrange'; id: string; changes: Change[] }
);
type StepOf<Kind extends Step['kind']> = Extract<Step, { kind: Kind }>;
export type ArrangeStep = StepOf<'arrange'>;

type Direction = 'undo' | 'redo';
/**
 * The step as it can be moved back again, or why there is none. `lost`: it cannot be done any more,
 * so the one before it is next. `asked`: the person decides. `later`: it stays where it is.
 */
type Outcome = Step | 'lost' | 'asked' | 'later';

/** An edit that cannot be undone, because someone has changed the same since. */
export interface UndoClash {
	label: string;
	/** Who has. Undefined: it is not known any more. */
	name: string | undefined;
	before: string;
	mine: string;
	current: string;
	restore: () => void;
}

/** How a step is done. These do not add to the history, except `arrange`. */
interface Options {
	put: (handle: string, value: unknown) => void;
	/** Why it did not happen, or the step back. */
	rearrange: (field: string, operations: Operation[]) => string | ArrangeStep;
	/** A new edit of the person. */
	arrange: (field: string, operations: Operation[]) => string | undefined;
	onclash: (path: string, clash: Omit<UndoClash, 'name'>) => void;
}

/** What this person has done, and what they have taken back. */
export class History {
	readonly #form: DraftForm;
	readonly #texts: Texts;
	readonly #options: Options;
	#undo = $state.raw<Step[]>([]);
	#redo = $state.raw<Step[]>([]);
	/** Edits of a text are steps back now, and not new ones. */
	#moving = false;

	constructor(form: DraftForm, texts: Texts, options: Options) {
		this.#form = form;
		this.#texts = texts;
		this.#options = options;
	}
	get canUndo() {
		return this.#undo.length > 0;
	}
	get canRedo() {
		return this.#redo.length > 0;
	}

	clear() {
		this.#undo = [];
		this.#redo = [];
	}
	/** An edit of a text that Yjs has in its own history. */
	addText(handle: string) {
		if (!this.#moving) this.#remember({ kind: 'text', handle, at: Date.now() });
	}
	/** Values of one field set without a pause are one step. */
	addValue(handle: string, before: unknown, after: unknown) {
		const last = this.#undo.at(-1);
		const now = Date.now();
		if (last?.kind === 'value' && last.handle === handle && now - last.at < PAUSE) {
			this.#undo = [...this.#undo.slice(0, -1), { ...last, after, at: now }];
		} else this.#remember({ kind: 'value', handle, before, after, at: now });
	}
	addArrangement(step: ArrangeStep) {
		this.#remember(step);
	}
	#remember(step: Step) {
		const last = this.#undo.at(-1);
		// Typing in another field ends the edit, so the order of the history stays true.
		if (last && last.handle !== step.handle) this.#texts.stopIn(last.handle);
		this.#undo = [...this.#undo, step];
		for (const { handle } of this.#redo) this.#texts.clearRedo(handle);
		this.#redo = [];
	}
	/** Arrangements that did not happen. */
	forget(ids: string[]) {
		const isKept = (step: Step) => step.kind !== 'arrange' || !ids.includes(step.id);
		this.#undo = this.#undo.filter(isKept);
		this.#redo = this.#redo.filter(isKept);
	}
	/** The server knows what others had done in the element by then. By the id of an arrangement. */
	correct(changes: Record<string, Change[]>) {
		const withTruth = (step: Step) =>
			step.kind === 'arrange' && own(changes, step.id)
				? { ...step, changes: changes[step.id]! }
				: step;
		this.#undo = this.#undo.map(withTruth);
		this.#redo = this.#redo.map(withTruth);
	}

	/**
	 * Takes back or repeats the last edit of this person that is still there. Returns what to show.
	 * `isAll`: edits that someone has changed since are passed over without a question.
	 */
	move(from: Direction, isAll = false): string | undefined {
		const [steps, others] = from === 'undo' ? [this.#undo, this.#redo] : [this.#redo, this.#undo];
		const left = [...steps];
		let moved: Step | undefined;
		this.#moving = true;
		while (!moved && left.length > 0) {
			const step = left.pop()!;
			const outcome = this.#take(step, from, isAll);
			if (outcome === 'lost') continue;
			if (outcome === 'later') left.push(step);
			if (typeof outcome === 'string') break;
			moved = outcome;
		}
		this.#moving = false;
		const added = moved ? [...others, moved] : others;
		[this.#undo, this.#redo] = from === 'undo' ? [left, added] : [added, left];
		return moved && this.#placeOf(moved);
	}
	#take(step: Step, from: Direction, isAll: boolean): Outcome {
		if (step.kind === 'arrange') return this.#takeArrangement(step, from, isAll);
		if (step.kind === 'value') return this.#takeValue(step, from, isAll);
		const isMoved = this.#texts.move(step.handle, from);
		this.#texts.stopIn(step.handle);
		return isMoved ? step : 'lost';
	}
	#takeArrangement(step: ArrangeStep, from: Direction, isAll: boolean): Outcome {
		const form = this.#form;
		const { field, id } = partsOf(step.handle);
		const label = form.labelOf(step.handle);
		const value: unknown = $state.snapshot(form.values[field]);
		const nodes = form.isTranslation
			? nodesToArrange(value, form.origin?.[field])
			: isComposition(value)
				? value
				: [];
		const back = wayBack(componentsOf(form, field), nodes, step.changes);
		const done = back
			? this.#options.rearrange(field, back)
			: `${label} was changed by someone else`;
		if (typeof done !== 'string') return done;
		const [change] = step.changes;
		const clash = step.changes.length === 1 && !back && clashIn(nodes, change!);
		if (clash && !isAll && from === 'undo') {
			const { name, isStyle, restore } = clash;
			const show = (value: unknown) => showValue(value, form.names);
			const path = `${field}.${id}`;
			this.#options.onclash(isStyle ? path : `${path}.${name}`, {
				label: isStyle ? `${label} · ${labelOfProperty(name)}` : form.labelOf(`${path}.${name}`),
				before: show(clash.before),
				mine: show(clash.mine),
				current: show(clash.current),
				restore: () => {
					const refused = this.#options.arrange(field, [restore]);
					if (refused) toast(refused, { id: MOVE });
				},
			});
			return 'asked';
		}
		toast(done, {
			id: MOVE,
			description:
				done === OFFLINE ? undefined : 'Your earlier change of the structure cannot be undone.',
		});
		return done === OFFLINE ? 'later' : 'lost';
	}
	#takeValue(step: StepOf<'value'>, from: Direction, isAll: boolean): Outcome {
		const form = this.#form;
		const { handle } = step;
		const [now, next] = from === 'undo' ? [step.after, step.before] : [step.before, step.after];
		if (!form.has(handle)) return 'lost';
		if (same(readPath(form.values, handle), now)) {
			this.#options.put(handle, next);
			// The next edit of the field is another one.
			return { ...step, at: 0 };
		}
		if (!isAll && from === 'undo') {
			const { field } = partsOf(handle);
			const all = $state.snapshot(form.values);
			const show = (value: unknown) =>
				form.show(handle, { ...all, [field]: writePath(all, handle, value) });
			this.#options.onclash(handle, {
				label: form.labelOf(handle),
				before: show(next),
				mine: show(now),
				current: form.show(handle, form.shown),
				restore: () => {
					form.set(handle, next);
					void form.focusField(handle);
				},
			});
			return 'asked';
		}
		toast(`${form.labelOf(handle)} was changed by someone else`, {
			id: MOVE,
			description: 'Your earlier edit of it cannot be undone.',
		});
		return 'lost';
	}
	#placeOf(step: Step): string {
		if (step.kind !== 'arrange' || this.#form.has(step.handle)) return step.handle;
		// What is gone again was in there.
		const last = step.changes.at(-1)!;
		const isInPlace =
			'trait' in last || 'prop' in last || 'props' in last || 'style' in last || 'part' in last;
		const parent = isInPlace ? undefined : last.before?.spot.parent;
		const { field } = partsOf(step.handle);
		return parent === undefined ? field : `${field}.${parent}`;
	}
}
