import { CHILDREN } from '../../composition.ts';
import type { Box, Level, ToPage } from '../../preview/messages.ts';
import type { Structure } from './structure.svelte.ts';

interface Of {
	readonly structure: Structure;
	readonly scale: number;
	tell: (message: ToPage) => void;
}

/** Near the top and the bottom the page moves on. */
const NEAR = 40;

export const lineOf = ({ box, axis }: Level, isAfter: boolean): Box =>
	axis === 'x'
		? { ...box, x: box.x + (isAfter ? box.width : 0), width: 0 }
		: { ...box, y: box.y + (isAfter ? box.height : 0), height: 0 };

/** A thing that is dragged over the page. */
export class PageDrag {
	readonly #of: Of;
	/** What the line of the place is next to. */
	level = $state.raw<Level>();

	constructor(of: Of) {
		this.#of = of;
	}

	/** What the page has under the point. */
	over(levels: Level[]) {
		const { structure } = this.#of;
		// The answer can come after the drop.
		if (!structure.drag) return;
		// Where the innermost one does not take it, the one around may.
		this.level = levels.find(({ path, part }) => structure.aimAt(path, part));
		if (levels.length === 0) structure.aim(undefined, { slot: CHILDREN }, 'inside');
	}
	ondragover = (event: DragEvent & { currentTarget: HTMLElement }) => {
		event.preventDefault();
		const { tell, scale } = this.#of;
		const { left, top, height } = event.currentTarget.getBoundingClientRect();
		const y = event.clientY - top;
		if (y < NEAR || y > height - NEAR) tell({ type: 'scroll', by: y < NEAR ? -16 : 16 });
		tell({ type: 'point', x: (event.clientX - left) / scale, y: y / scale });
	};
	leave = () => {
		this.level = undefined;
		this.#of.structure.leave();
	};
	drop = (event: DragEvent) => {
		event.preventDefault();
		this.level = undefined;
		this.#of.structure.drop();
	};
}
