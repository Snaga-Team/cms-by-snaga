import {
	breakpointOf,
	clamp,
	clampZoom,
	fitOf,
	readSettings,
	WIDTHS,
	type CanvasSettings,
} from './canvas.ts';

import type { Forced } from '../../preview/messages.ts';

const KEY = 'snaga-canvas';

/** How the person looks at the site in Visual. The browser remembers it for all entries. */
export class CanvasView {
	#settings = $state.raw(readSettings(localStorage.getItem(KEY)));
	/** Of the site, as the operating system has it when undefined. */
	theme = $state<'light' | 'dark'>();
	/** Room for the site, in pixels of the screen. */
	available = $state(0);
	/** While an edge is dragged: Fit would pull the edge from under the pointer. */
	#held = $state<number>();

	/** The page of the site, to look at how its elements are styled. */
	document: () => Document | undefined = () => undefined;
	/** Grows each time the page shows something new. */
	shown = $state(0);
	/** A state that the person wants to see. */
	forced = $state.raw<Forced>();

	/** Of the person that this one follows. It is not remembered. */
	lent = $state<number>();
	/** The person has set the width themselves. */
	onresize: (() => void) | undefined;

	readonly width = $derived(this.lent ?? this.#settings.width);
	readonly layers = $derived(this.#settings.layers);
	readonly overlay = $derived(this.#settings.overlay);
	readonly inspector = $derived(this.#settings.inspector);
	readonly tools = $derived(this.#settings.tools);
	readonly folded = $derived(this.#settings.folded);
	readonly breakpoint = $derived(breakpointOf(this.width));
	readonly isFit = $derived(this.#settings.zoom[this.breakpoint.handle] === undefined);
	readonly scale = $derived(
		this.#held ?? this.#settings.zoom[this.breakpoint.handle] ?? fitOf(this.width, this.available),
	);

	set(changes: Partial<CanvasSettings>) {
		this.#settings = { ...this.#settings, ...changes };
		localStorage.setItem(KEY, JSON.stringify(this.#settings));
	}
	fold = (group: string) =>
		this.set({
			folded: this.folded.includes(group)
				? this.folded.filter((one) => one !== group)
				: [...this.folded, group],
		});
	resize = (width: number) => {
		this.lent = undefined;
		this.set({ width: Math.round(clamp(width, WIDTHS)) });
		this.onresize?.();
	};
	/** Undefined: fits the canvas. */
	zoomTo = (zoom: number | undefined) => {
		const { [this.breakpoint.handle]: _, ...others } = this.#settings.zoom;
		this.set({
			zoom: zoom === undefined ? others : { ...others, [this.breakpoint.handle]: clampZoom(zoom) },
		});
	};
	hold = (on: boolean) => (this.#held = on ? this.scale : undefined);
}
