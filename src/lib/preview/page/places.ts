import { boxOf, elementsInside, PageElements, pick } from '../elements.ts';
import { BODY_MARK, FIELD_MARK, type Box, type Pick } from '../messages.ts';

/** What the editor has set and the person has chosen. The parts of the page share one. */
export interface Now {
	/** The site works as for a visitor. */
	interactive: boolean;
	/** Undefined: there is no canvas around, only a form beside the page. */
	how: Pick | undefined;
	selected: string | undefined;
}

const pathOf = (element: Element) => element.getAttribute(FIELD_MARK)!;
const markedAt = (target: EventTarget | null) =>
	target instanceof Element ? (target.closest(`[${FIELD_MARK}]`) ?? undefined) : undefined;

/** The elements of a field, or what is marked inside it, or the field around it. */
function elementsOf(path: string, marked: Element[]): Element[] {
	const inside = marked.filter((one) => pathOf(one).startsWith(`${path}.`));
	for (let at = path; at; at = at.slice(0, Math.max(at.lastIndexOf('.'), 0))) {
		const exact = marked.filter((one) => pathOf(one) === at);
		if (exact.length > 0) return exact;
		if (at === path && inside.length > 0) return inside;
	}
	return [];
}

export const boxesOf = (elements: Element[]): Box[] =>
	elements
		.map((element) => element.getBoundingClientRect())
		.filter(({ width, height }) => width > 0 && height > 0)
		.map(({ x, y, width, height }) => ({ x, y, width, height }));

const isBody = (path: string | undefined) =>
	path !== undefined && document.body.getAttribute(BODY_MARK) === path;
const findMarked = (path: string | undefined) =>
	path === undefined ? [] : elementsOf(path, [...document.querySelectorAll(`[${FIELD_MARK}]`)]);

/** Where the elements and the fields are on the page, and which of them is at a node. */
export class Places {
	readonly elements = new PageElements();
	readonly #now: Now;

	constructor(now: Now) {
		this.#now = now;
	}

	/** What the site shows for the path. */
	nodesAt(path: string): Element[] {
		const element = this.elements.find(path);
		return element ? elementsInside(element.range) : findMarked(path);
	}
	boxesAt(path: string | undefined): Box[] {
		if (isBody(path)) return boxesOf([document.body]);
		const element = this.elements.find(path);
		return element ? boxOf(element.range) : boxesOf(findMarked(path));
	}
	/** Only of the thing itself, and not of what is around it. */
	placeAt(path: string): Box | undefined {
		if (path === '') return boxesOf([document.documentElement])[0];
		if (isBody(path)) return boxesOf([document.body])[0];
		const element = this.elements.find(path);
		if (element?.path === path) return boxOf(element.range)[0];
		return boxesOf(findMarked(path).filter((one) => pathOf(one) === path))[0];
	}
	/** The element of the page that the node itself belongs to, and not one inside it. */
	ownerOf(node: Element) {
		const at = this.elements.find(this.elements.around(node).at(-1));
		return at && elementsInside(at.range).includes(node) ? at : undefined;
	}

	/** An element of the page, or a field that the site has marked. */
	pathUnder(target: Element | undefined, isDirect = false): string | undefined {
		const { how, selected } = this.#now;
		const around = target ? this.elements.around(target) : [];
		if (around.length > 0)
			return pick(around, this.elements.chain(selected), (!isDirect && how) || 'inner');
		const marked = markedAt(target ?? null);
		return marked && pathOf(marked);
	}
	/** Free room of the page. The header of the site is not a part of it. */
	bodyUnder(target: Element | undefined): string | undefined {
		return this.#now.how === 'outer' && target && this.elements.isAroundAll(target)
			? (document.body.getAttribute(BODY_MARK) ?? undefined)
			: undefined;
	}

	/** Scrolls to it when it is not in the window as a whole. */
	show(path: string | undefined) {
		// It is there wherever the page stands.
		if (isBody(path)) return;
		const [box] = this.boxesAt(path);
		if (!box) return;
		const { y: top, height } = box;
		const bottom = top + height;
		if (top >= 0 && bottom <= innerHeight) return;
		// `scrollIntoView` would move the editor too.
		const margin = height < innerHeight ? (innerHeight - height) / 2 : 16;
		scrollTo({ top: scrollY + top - margin });
	}
}
