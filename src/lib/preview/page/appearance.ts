import { tick } from 'svelte';
import { STATE_MARK } from '../../styles.ts';
import { canvas } from '../editing.svelte.ts';
import { cellsOf, elementsInside } from '../elements.ts';
import { EMPTY_MARK, HIDDEN_MARK, type DemoState, type Forced, type Waiting } from '../messages.ts';
import { States } from '../states.ts';
import { boxesOf, type Now, type Places } from './places.ts';

/** Containers of the CMS that wait for their first element. */
const EMPTY = `:where(${[
	'section',
	'container',
	'div',
	'row',
	'column',
	'grid',
	'link-block',
	'collection-list',
]
	.map((name) => `.snaga-${name}`)
	.join()}):empty`;
const ROOMY = `:where([${EMPTY_MARK}]):empty`;
/**
 * Room to see and to hit them. It is content, so a height that the person gave stays as it is, and
 * what does not fit in it takes no clicks.
 */
const ROOM = `${ROOMY}::before {
	content: ''; display: block; grid-area: 1 / 1 / -1 / -1;
	min-width: 100px; height: 100px; pointer-events: none;
}`;

function addStyle(text: string) {
	const style = document.createElement('style');
	style.textContent = text;
	document.head.append(style);
	return style;
}

/** How the page looks in the editor and not for a visitor: what is hidden, empty or in a state. */
export class Appearance {
	readonly #now: Now;
	readonly #places: Places;
	readonly #states = new States();
	readonly #styles = [addStyle(`[${HIDDEN_MARK}] { display: none !important; }`), addStyle(ROOM)];
	#hidden: string[] = [];
	#emptied: string[] = [];
	#forced: Forced | undefined;

	constructor(now: Now, places: Places) {
		this.#now = now;
		this.#places = places;
	}

	hide(paths: string[]) {
		this.#hidden = paths;
		this.#applyHidden();
	}
	#applyHidden() {
		const { elements } = this.#places;
		const wanted = new Set(
			(this.#now.interactive ? [] : this.#hidden).flatMap((path) => {
				const found = elements.find(path);
				return found?.path === path ? elementsInside(found.range) : [];
			}),
		);
		for (const element of document.querySelectorAll(`[${HIDDEN_MARK}]`)) {
			if (!wanted.has(element)) element.removeAttribute(HIDDEN_MARK);
		}
		for (const element of wanted) element.setAttribute(HIDDEN_MARK, '');
	}

	empty(paths: string[]) {
		this.#emptied = paths;
		void this.applyEmptied();
	}
	/** The chosen element can come to the page with it, or go. */
	async applyEmptied() {
		const next = this.#now.interactive ? [] : this.#emptied;
		if (next.join() === canvas.emptied.join()) return;
		canvas.emptied = next;
		await tick();
		this.#places.show(this.#now.selected);
	}

	force(forced: Forced | undefined) {
		this.#forced = forced;
		this.#applyForced();
	}
	#applyForced() {
		const forced = this.#forced;
		const wanted =
			!this.#now.interactive && forced ? document.querySelector(`.${forced.mark}`) : null;
		for (const element of document.querySelectorAll(`[${STATE_MARK}]`)) {
			if (element !== wanted) element.removeAttribute(STATE_MARK);
		}
		if (forced) wanted?.setAttribute(STATE_MARK, forced.state);
	}

	showStates(states: DemoState[]) {
		this.#states.show(states);
	}

	/** Again and again, because the site makes its elements anew when they change. */
	apply() {
		if (this.#hidden.length > 0) this.#applyHidden();
		if (this.#forced) this.#applyForced();
		this.#states.apply();
	}

	/** Only on the canvas, where elements are added. A visitor sees nothing of it. */
	findEmpty(): Waiting[] {
		const { how, interactive } = this.#now;
		const found = new Map<Element, string>();
		for (const element of how === 'outer' && !interactive ? document.querySelectorAll(EMPTY) : []) {
			// Those of a shared section have no marks, and nothing is added to them here.
			const at = this.#places.ownerOf(element);
			if (at) found.set(element, at.path);
		}
		for (const element of document.querySelectorAll(`[${EMPTY_MARK}]`)) {
			if (!found.has(element)) element.removeAttribute(EMPTY_MARK);
		}
		for (const element of found.keys()) element.setAttribute(EMPTY_MARK, '');
		return [...found].flatMap(([element, path]) => {
			const [box] = boxesOf([element]);
			return box ? [{ path, box, cells: cellsOf(element) }] : [];
		});
	}

	/** The page as a visitor sees it. `interactive` is set by then. */
	stop() {
		this.hide([]);
		this.force(undefined);
		this.showStates([]);
		canvas.emptied = [];
		this.findEmpty();
		for (const style of this.#styles) style.remove();
	}
}
