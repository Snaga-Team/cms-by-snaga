import { arrange, type Operation } from '../../arrangement.ts';
import {
	hasElement,
	isComposition,
	partsOf,
	writePath,
	type CompositionNode,
} from '../../composition.ts';
import { changesOf, same, type Values } from '../../merge.ts';
import type { CopyPerson, InsideAnswer } from '../../server/visual/copy-types.ts';

import type { ApiResult } from '../api.ts';
import { DraftForm, workingCopy } from '../content/draft-form.svelte.ts';
import { historyKey } from '../history-keys.ts';
import type { LocalCopy } from '../visual/local-copy.ts';
import type { SharedForm } from '../visual/shared-form.svelte.ts';

/** What the canvas, the layers and the inspector work with. */
export type PageForm = SharedForm | TemplateForm;

interface Step {
	/** What the person edited: the next letter in the same place belongs to the same step. */
	handle: string;
	values: Values;
	at: number;
}
const PAUSE = 1000;

/** A template or a shared section that one person edits. Its elements work as those of an entry. */
export class TemplateForm extends DraftForm {
	readonly people: CopyPerson[] = [];
	#undo = $state.raw<Step[]>([]);
	#redo = $state.raw<Step[]>([]);
	readonly canUndo = $derived(this.mayEdit && this.#undo.length > 0);
	readonly canRedo = $derived(this.mayEdit && this.#redo.length > 0);

	#remember(handle: string, isTyping: boolean) {
		const last = this.#undo.at(-1);
		const at = Date.now();
		if (isTyping && this.#redo.length === 0 && last?.handle === handle && at - last.at < PAUSE) {
			this.#undo = [...this.#undo.slice(0, -1), { ...last, at }];
			return;
		}
		// A step without its time cannot be continued.
		const step = { handle, values: $state.snapshot(this.values), at: isTyping ? at : 0 };
		this.#undo = [...this.#undo, step];
		this.#redo = [];
	}
	override set(handle: string, value: unknown) {
		if (!this.mayEdit || same(this.read(handle), value)) return;
		const { field, id } = partsOf(handle);
		if (id !== undefined && !hasElement(this.values, handle)) return;
		this.#remember(handle, true);
		this.values[field] = writePath($state.snapshot(this.values), handle, value);
	}
	/** Returns why the structure did not change. */
	arrange(
		field: string,
		operations: Operation[],
		isLocked?: (node: CompositionNode) => boolean,
	): string | undefined {
		const editor = this.fieldAt(field);
		if (!this.mayEdit || editor?.type !== 'visual_editor') return 'It cannot be edited now';
		const value = $state.snapshot(this.values[field]);
		const nodes = isComposition(value) ? value : [];
		const outcome = arrange(editor.components, nodes, operations, isLocked);
		if (outcome.refused !== undefined) return outcome.refused;
		if (outcome.changes.length === 0) return undefined;
		this.#remember(`${field}.${outcome.changes.at(-1)!.id}`, false);
		this.values[field] = outcome.nodes;
		return undefined;
	}
	#move(from: 'undo' | 'redo') {
		const [steps, others] = from === 'undo' ? [this.#undo, this.#redo] : [this.#redo, this.#undo];
		const step = steps.at(-1);
		if (!this.mayEdit || !step) return;
		const back = { handle: step.handle, values: $state.snapshot(this.values), at: 0 };
		this.values = step.values;
		const [left, added] = [steps.slice(0, -1), [...others, back]];
		[this.#undo, this.#redo] = from === 'undo' ? [left, added] : [added, left];
		void this.focusField(step.handle);
	}
	undo = () => this.#move('undo');
	redo = () => this.#move('redo');
	/** What is not saved, for the browser to keep. */
	get unsaved(): LocalCopy | undefined {
		if (!this.dirty) return undefined;
		const mine = $state.snapshot(this.values);
		const handles = Object.keys(changesOf(this.base, mine));
		const only = (values: Values) =>
			Object.fromEntries(handles.map((handle) => [handle, values[handle] ?? null]));
		return { time: Date.now(), base: only(this.base), mine: only(mine) };
	}
	/** Brings back what a closed form has left. The file could have changed since. */
	restore({ base, mine }: LocalCopy) {
		const current = this.stored;
		const now = workingCopy(current);
		this.stored = { ...current, draft: { ...now, ...base } };
		this.values = { ...now, ...mine };
		this.meet(current);
	}
	#forget() {
		this.#undo = [];
		this.#redo = [];
	}

	override async save(attempt = 1, seenOrigin = this.stored.origin): Promise<boolean> {
		const before = $state.snapshot(this.values);
		const isSaved = await super.save(attempt, seenOrigin);
		// Someone else's edits came with the answer. Going back must not take them away.
		if (!same(before, $state.snapshot(this.values))) this.#forget();
		return isSaved;
	}
	override reset(current: Parameters<DraftForm['reset']>[0]) {
		super.reset(current);
		this.#forget();
	}

	override onkeydown = (event: KeyboardEvent) => {
		const move = historyKey(event);
		if (move) {
			event.preventDefault();
			event.stopPropagation();
			this.#move(move);
			return;
		}
		const isSave = event.key.toLowerCase() === 's' || event.code === 'KeyS';
		if (!isSave || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
		event.preventDefault();
		if (!event.repeat) void this.save();
	};

	/** Its values come from the entries. */
	override sourceField(_handle: string) {
		return undefined;
	}
	/** Nobody else sees the form, and the thing has no translations. */
	focus(_path: string | undefined) {}
	carry(_path: string | undefined) {}
	inside = async (_path: string): Promise<ApiResult<InsideAnswer>> => ({
		ok: true,
		status: 200,
		data: { translations: [] },
	});
}
