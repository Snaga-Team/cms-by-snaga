import { partsOf, readPath } from '../../../composition.ts';
import type { Values } from '../../../merge.ts';
import type { DraftForm } from '../../content/draft-form.svelte.ts';
import { withEdit } from './page-edits.ts';

/** The shared copy as the server has it, without what is not sent yet. Texts are in `Texts`. */
export class SharedCopy {
	readonly #form: DraftForm;
	#id = '';
	/** What is on the screen: everything up to this change of the shared copy. */
	#rev = 0;
	/** Own changes after it: what others did in between is still on the way. */
	#ahead = new Set<number>();
	#values: Values;
	/** When a field was last set by the shared copy. */
	#setAt = new Map<string, number>();
	#keep: Values = {};

	constructor(form: DraftForm, values: Values) {
		this.#form = form;
		this.#values = values;
	}
	/** Empty until the first state comes. */
	get id() {
		return this.#id;
	}
	get rev() {
		return this.#rev;
	}
	get values() {
		return this.#values;
	}
	get keep() {
		return this.#keep;
	}

	/** Another copy has taken the place of this one. Its values follow in `replace`. */
	begin(id: string) {
		this.#id = id;
		this.#ahead.clear();
	}
	replace(rev: number, values: Values, keep: Values) {
		this.#rev = rev;
		this.#advance();
		this.#setAt.clear();
		this.#values = values;
		this.#keep = keep;
	}
	/** An edit of someone else. */
	follow(rev: number, values: Values, keep: Values) {
		this.#rev = rev;
		this.#advance();
		for (const [handle, value] of Object.entries(values)) this.share(handle, value, rev);
		this.#keep = keep;
	}
	/** An edit of this form that has become the change `rev`. */
	own(rev: number) {
		this.#ahead.add(rev);
		this.#advance();
	}
	#advance() {
		while (this.#ahead.delete(this.#rev + 1)) this.#rev++;
	}
	/** Puts a value into the shared copy, unless a later change of it has already come. */
	share(path: string, value: unknown, rev: number) {
		const { field } = partsOf(path);
		const later = [...this.#setAt].filter(([, at]) => at > rev).map(([one]) => one);
		if (later.includes(path) || later.includes(field)) return;
		const before = this.#values;
		this.#values = later
			.filter((one) => one.startsWith(`${path}.`))
			.reduce(
				(all, one) => withEdit(this.#form, all, one, readPath(before, one)),
				withEdit(this.#form, before, path, value),
			);
		this.#setAt.set(path, rev);
	}
	shareKeep(keep: Values, unkeep: Iterable<string>) {
		this.#keep = { ...this.#keep, ...keep };
		for (const handle of unkeep) delete this.#keep[handle];
	}
}
