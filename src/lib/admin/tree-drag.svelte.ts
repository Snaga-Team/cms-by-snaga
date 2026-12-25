import {
	branchOf,
	clampDrop,
	dropOf,
	targetOf,
	type Drop,
	type Target,
	type TreeRow,
} from './tree-drag.ts';

/** Width of one level in pixels, as `--level` in the markup. */
export const LEVEL = 24;

interface Options<T> {
	/** On the screen: without the closed branches. */
	rows: () => T[];
	mayStart: () => boolean;
	/** The deepest level for this row, from 0. */
	limitOf?: (row: T) => number;
	ondrop: (row: T, target: Target, isSameParent: boolean) => void;
}

/** Moves a row of a tree with the mouse or the keyboard. The parent changes the tree itself. */
export class TreeDrag<T extends TreeRow & { title: string }> {
	readonly #options: Options<T>;
	#moving = $state.raw<{
		row: T;
		drop: Drop;
		/** The mouse is over the middle of this row. */
		into?: string | undefined;
		byKeyboard: boolean;
		startX: number;
	}>();

	constructor(options: Options<T>) {
		this.#options = options;
	}

	readonly #rows = $derived.by(() => this.#options.rows());
	readonly #branch = $derived(
		this.#moving ? branchOf(this.#rows, this.#moving.row.key).map(({ key }) => key) : [],
	);
	readonly #others = $derived(this.#rows.filter(({ key }) => !this.#branch.includes(key)));
	readonly #limit = $derived.by(() =>
		this.#moving ? (this.#options.limitOf?.(this.#moving.row) ?? Infinity) : Infinity,
	);
	/** Where the row would go: inside another one, or at a line between two. */
	readonly mark = $derived.by(
		():
			| { inside?: string; before?: string; after?: string | undefined; depth: number }
			| undefined => {
			if (!this.#moving) return undefined;
			const { gap, depth } = this.#moving.drop;
			if (this.#moving.into) return { inside: this.#moving.into, depth };
			const above = this.#others[gap - 1];
			const next = this.#others[gap];
			// Only inside this row, not between its nested ones.
			if (above && depth > above.place.depth && next?.place.depth !== depth) {
				return { inside: above.key, depth };
			}
			return next ? { before: next.key, depth } : { after: this.#rows.at(-1)?.key, depth };
		},
	);
	/** For people who do not see the line. */
	readonly spoken = $derived.by(() => {
		if (!this.#moving?.byKeyboard) return '';
		const { parent, before } = targetOf(this.#others, this.#moving.drop);
		const titleOf = (key: string) => this.#others.find((row) => row.key === key)?.title;
		const where = parent ? `under ${titleOf(parent)}` : 'at the top level';
		return `${this.#moving.row.title}: ${where}, ${before ? `before ${titleOf(before)}` : 'last'}. Arrows move, Enter drops, Escape cancels.`;
	});

	classOf = (key: string) => [
		this.#branch.includes(key) && 'opacity-40',
		this.mark?.inside === key &&
			'bg-accent outline-1 -outline-offset-1 outline-primary outline-dashed',
	];
	isHeld = (key: string) => this.#moving?.byKeyboard === true && this.#moving.row.key === key;

	#pick(row: T, byKeyboard: boolean, startX = 0) {
		this.#moving = { row, drop: dropOf(this.#rows, row.key), byKeyboard, startX };
	}
	#moveTo(drop: Drop, into?: string) {
		if (!this.#moving) return;
		const step = drop.gap < this.#moving.drop.gap ? -1 : 1;
		const next = clampDrop(this.#others, drop, this.#limit, step);
		this.#moving = { ...this.#moving, drop: next, into };
	}
	cancel = () => (this.#moving = undefined);

	drop() {
		if (!this.#moving) return;
		const { row } = this.#moving;
		const target = targetOf(this.#others, this.#moving.drop);
		const start = targetOf(this.#others, dropOf(this.#rows, row.key));
		this.#moving = undefined;
		const isSameParent = target.parent === start.parent;
		if (!isSameParent || target.before !== start.before) {
			this.#options.ondrop(row, target, isSameParent);
		}
	}

	ondragstart(event: DragEvent, row: T) {
		if (!this.#options.mayStart() || !event.dataTransfer) return event.preventDefault();
		event.dataTransfer.effectAllowed = 'move';
		// Firefox starts a drag only with data.
		event.dataTransfer.setData('text/plain', row.title);
		const line = (event.currentTarget as HTMLElement).closest('tr')!;
		event.dataTransfer.setDragImage(line, event.clientX - line.getBoundingClientRect().left, 24);
		this.#pick(row, false, event.clientX);
	}

	ondragover = (event: DragEvent) => {
		if (!this.#moving || this.#moving.byKeyboard) return;
		event.preventDefault();
		const line = (event.target as Element).closest<HTMLElement>('tr[data-key]');
		const index = this.#others.findIndex(({ key }) => key === line?.dataset.key);
		if (!line || index < 0) return;
		const { top, height } = line.getBoundingClientRect();
		const part = (event.clientY - top) / height;
		const { key, place, leaf } = this.#others[index]!;
		if (part > 0.25 && part < 0.75 && !leaf && place.depth < this.#limit) {
			// After the ones that are already there.
			const gap = index + branchOf(this.#others, key).length;
			this.#moveTo({ gap, depth: place.depth + 1 }, key);
			return;
		}
		const shift = Math.round((event.clientX - this.#moving.startX) / LEVEL);
		this.#moveTo({
			gap: part < 0.5 ? index : index + 1,
			depth: this.#moving.row.place.depth + shift,
		});
	};

	onkeydown(event: KeyboardEvent, row: T) {
		const isPress = event.key === 'Enter' || event.key === ' ';
		if (!this.#moving) {
			if (!isPress || !this.#options.mayStart()) return;
			event.preventDefault();
			this.#pick(row, true);
			return;
		}
		const { gap, depth } = this.#moving.drop;
		const steps: Record<string, Drop> = {
			ArrowUp: { gap: gap - 1, depth },
			ArrowDown: { gap: gap + 1, depth },
			ArrowLeft: { gap, depth: depth - 1 },
			ArrowRight: { gap, depth: depth + 1 },
		};
		const step = steps[event.key];
		if (step) this.#moveTo(step);
		else if (isPress) this.drop();
		else if (event.key === 'Escape') this.cancel();
		else return;
		event.preventDefault();
	}
	/** The handle lost the focus. */
	onblur = () => {
		if (this.#moving?.byKeyboard) this.cancel();
	};
}
