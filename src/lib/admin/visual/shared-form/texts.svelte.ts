import { tick } from 'svelte';
import * as Y from 'yjs';
import type { Values } from '../../../merge.ts';
import type { CopyState } from '../../../server/visual/copy-types.ts';
import { decodeUpdate, mayUndo, SharedText } from '../../../shared-text.ts';
import type { DraftForm, SharedEditing } from '../../content/draft-form.svelte.ts';

/** Origins of changes in a Yjs document. */
const REMOTE = 'remote';
const LOCAL = 'local';
const REPAIR = 'repair';
/** Typing without a longer pause is one edit. */
export const PAUSE = 500;

interface Options {
	/** The text has changed here. `isOwn`: the person has done it themselves. */
	onedit: (handle: string, change: Uint8Array, value: () => unknown, isOwn: boolean) => void;
	/** The history of a text has one more edit. */
	onstep: (handle: string) => void;
}

/** Texts that several people write at once, each with the history of this person. */
export class Texts {
	readonly #form: DraftForm;
	readonly #options: Options;
	#all = $state.raw(new Map<string, { text: SharedText; editing: SharedEditing }>());

	constructor(form: DraftForm, options: Options) {
		this.#form = form;
		this.#options = options;
	}

	/** Texts of another copy have nothing in common with these. */
	replace(states: CopyState['texts']) {
		for (const { text } of this.#all.values()) text.doc.destroy();
		this.#all = new Map(
			Object.entries(states).map(([handle, { kind, state }]) => [
				handle,
				this.#open(handle, kind, state),
			]),
		);
	}
	#open(handle: string, kind: SharedText['kind'], update: string) {
		const text = new SharedText(kind);
		Y.applyUpdate(text.doc, decodeUpdate(update), REMOTE);
		const undo = new Y.UndoManager(text.type, {
			trackedOrigins: new Set([LOCAL]),
			captureTimeout: PAUSE,
			deleteFilter: mayUndo,
		});
		text.doc.on('update', (change: Uint8Array, origin: unknown) => {
			if (origin === REMOTE) {
				if (this.#form.mayEdit) queueMicrotask(() => text.repair(REPAIR));
				return;
			}
			const value = () => text.valueOver(this.#form.base[handle]);
			this.#options.onedit(handle, change, value, origin !== REPAIR);
		});
		undo.on('stack-item-added', ({ type }: { type: 'undo' | 'redo' }) => {
			if (type === 'undo') this.#options.onstep(handle);
		});
		const editing = { fragment: text.type as Y.XmlFragment, undo };
		return { text, editing };
	}
	has = (handle: string) => this.#all.has(handle);
	/** What others have written. */
	merge(handle: string, update: string) {
		Y.applyUpdate(this.#all.get(handle)!.text.doc, decodeUpdate(update), REMOTE);
	}
	/** An edit of this person. */
	write(handle: string, value: unknown) {
		this.#all.get(handle)!.text.write(value, LOCAL);
	}
	values(): Values {
		return Object.fromEntries(
			[...this.#all].map(([handle, { text }]) => [handle, text.valueOver(this.#form.base[handle])]),
		);
	}
	/** For the editor of a formatted text. */
	editing(handle: string): SharedEditing | undefined {
		const found = this.#all.get(handle);
		return found?.text.kind === 'rich' ? found.editing : undefined;
	}

	/** False when nothing of the edit is left. */
	move(handle: string, from: 'undo' | 'redo'): boolean {
		return Boolean(this.#all.get(handle)?.editing.undo[from]());
	}
	/** What is typed next is another edit. */
	stopIn(handle: string) {
		this.#all.get(handle)?.editing.undo.stopCapturing();
	}
	clearRedo(handle: string) {
		this.#all.get(handle)?.editing.undo.clear(false, true);
	}

	/** Changes above the cursor move it, as they move the text. */
	async keepCaret(change: () => void) {
		const control = document.activeElement;
		const isText =
			control instanceof HTMLTextAreaElement ||
			(control instanceof HTMLInputElement && control.selectionStart !== null);
		const shared = isText && this.#all.get(control.id.slice('field-'.length))?.text;
		if (!isText || !shared || shared.kind !== 'plain') return change();
		const type = shared.type as Y.Text;
		const { selectionStart, selectionEnd, selectionDirection, scrollTop } = control;
		// Sticks to the letter before the cursor, so what others add right there stays after it.
		const [start, end] = [selectionStart ?? 0, selectionEnd ?? 0].map((index) =>
			Y.createRelativePositionFromTypeIndex(type, index, -1),
		);
		change();
		const at = (position: Y.RelativePosition) =>
			Y.createAbsolutePositionFromRelativePosition(position, shared.doc)?.index ?? 0;
		await tick();
		if (document.activeElement !== control) return;
		const [from, to] = [at(start!), at(end!)];
		if (control.selectionStart !== from || control.selectionEnd !== to) {
			control.setSelectionRange(from, to, selectionDirection ?? undefined);
			control.scrollTop = scrollTop;
		}
	}
}
