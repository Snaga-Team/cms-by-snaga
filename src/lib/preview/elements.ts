import { ANCHOR } from '../composition.ts';
import { ELEMENT_MARK, type Box, type Level, type Pick } from './messages.ts';

/** What a mark says. Undefined for any other node. */
function readMark(node: Node): { path: string; isEnd: boolean } | undefined {
	if (node.nodeType !== Node.COMMENT_NODE) return undefined;
	const found = ELEMENT_MARK.exec((node as Comment).data);
	return found ? { path: found[2]!, isEnd: found[1] === '/' } : undefined;
}

/** Elements of a page have no wrappers, so they are found between their marks. */
export class PageElements {
	#marks: Map<string, Comment> | undefined;
	readonly #observer = new MutationObserver(() => (this.#marks = undefined));

	constructor() {
		this.#observer.observe(document, { childList: true, subtree: true });
	}
	stop = () => this.#observer.disconnect();

	#read() {
		const marks = new Map<string, Comment>();
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
		while (walker.nextNode()) {
			const mark = readMark(walker.currentNode);
			if (mark && !mark.isEnd) marks.set(mark.path, walker.currentNode as Comment);
		}
		return marks;
	}
	/** The element that `editor.hero` or `editor.hero.text` is about. */
	find(path: string | undefined): { path: string; start: Comment; range: Range } | undefined {
		if (path === undefined) return undefined;
		this.#marks ??= this.#read();
		for (let at = path; at; at = at.slice(0, Math.max(at.lastIndexOf('.'), 0))) {
			const start = this.#marks.get(at);
			if (!start?.isConnected) continue;
			let end = start.nextSibling;
			while (end && !(readMark(end)?.isEnd && readMark(end)?.path === at)) end = end.nextSibling;
			if (!end) return undefined;
			const range = document.createRange();
			range.setStartAfter(start);
			range.setEndBefore(end);
			return { path: at, start, range };
		}
		return undefined;
	}
	/** Whether the node stands around all elements of the page, as `<main>` of the site does. */
	isAroundAll(node: Node): boolean {
		this.#marks ??= this.#read();
		const [first] = this.#marks.values();
		return (
			node === document.body ||
			node === document.documentElement ||
			(first !== undefined && node.contains(first))
		);
	}
	/** Paths of the elements that the node is in, the outermost first. */
	around(node: Node): string[] {
		const paths: string[] = [];
		for (let at: Node | null = node; at; at = at.parentNode) {
			let closed = 0;
			for (let before = at.previousSibling; before; before = before.previousSibling) {
				const mark = readMark(before);
				if (!mark) continue;
				if (mark.isEnd) closed++;
				else if (closed > 0) closed--;
				else paths.unshift(mark.path);
			}
		}
		return paths;
	}
	/** The same for a chosen element, with itself at the end. */
	chain(path: string | undefined): string[] {
		const found = this.find(path);
		return found ? [...this.around(found.start), found.path] : [];
	}
}

/**
 * What a click chooses. `under`: the elements under the pointer, `chosen`: the chosen one with those
 * around it, both from the outermost. With `outer` it is the first element that is not around the
 * chosen one too, so each double click goes one level deeper and a click next to it stays there.
 */
export function pick(under: string[], chosen: string[], how: Pick): string | undefined {
	if (how === 'inner') return under.at(-1);
	const common = under.findIndex((path, index) => path !== chosen[index]);
	const shared = common === -1 ? under.length : common;
	return under[Math.max(0, Math.min(shared, chosen.length - 1, under.length - 1))];
}

export const ANCHORS = `.snaga-${ANCHOR}`;
/** One frame for the whole element. A container with nothing in it can have no height. */
export function boxOf(range: Range): Box[] {
	const { x, y, width, height } = range.getBoundingClientRect();
	const [first] = elementsInside(range);
	// It has no size, but a place.
	const isAnchor = first?.matches(ANCHORS) && first.getClientRects().length > 0;
	return width > 0 || height > 0 || isAnchor ? [{ x, y, width, height }] : [];
}

/** Neighbours in a row stand along `x`, and those in a grid of several columns too. */
function axisOf(element: Element): Level['axis'] {
	const parent = element.parentElement && getComputedStyle(element.parentElement);
	if (parent?.display.endsWith('flex')) return parent.flexDirection.startsWith('row') ? 'x' : 'y';
	if (parent?.display.endsWith('grid')) {
		return parent.gridTemplateColumns.split(' ').length > 1 ? 'x' : 'y';
	}
	return getComputedStyle(element).display.startsWith('inline') ? 'x' : 'y';
}
/** What is under a point of the page, for something that is dragged there. */
export function levelsAt(elements: PageElements, x: number, y: number): Level[] {
	const under = document.elementFromPoint(x, y);
	return (under ? elements.around(under) : []).reverse().flatMap((path): Level[] => {
		const found = elements.find(path);
		const [box] = found ? boxOf(found.range) : [];
		const [first] = found ? elementsInside(found.range) : [];
		if (!box || !first) return [];
		const axis = axisOf(first);
		const part = axis === 'x' ? (x - box.x) / box.width : (y - box.y) / box.height;
		return [{ path, box, axis, part: Math.min(1, Math.max(0, part)) }];
	});
}

/** The cells of a grid that has nothing in it, from the corner of its content. */
export function cellsOf(grid: Element): Box[] {
	const style = getComputedStyle(grid);
	if (!style.display.endsWith('grid')) return [];
	const px = (value: string) => parseFloat(value) || 0;
	// Names of lines stand between the sizes: `[start] 120px 120px [end]`.
	const along = (tracks: string, gap: string, start: number) => {
		let next = start;
		return tracks
			.split(' ')
			.filter((track) => /^[\d.]+px$/.test(track))
			.map((track) => {
				const at = next;
				next += px(track) + px(gap);
				return { at, size: px(track) };
			});
	};
	const { x, y } = grid.getBoundingClientRect();
	const columns = along(
		style.gridTemplateColumns,
		style.columnGap,
		x + px(style.borderLeftWidth) + px(style.paddingLeft),
	);
	const rows = along(
		style.gridTemplateRows,
		style.rowGap,
		y + px(style.borderTopWidth) + px(style.paddingTop),
	);
	return rows.flatMap((row) =>
		columns.map((column) => ({ x: column.at, y: row.at, width: column.size, height: row.size })),
	);
}

const bare = (text: string | null) => (text ?? '').replace(/\s+/g, '');
/**
 * The place of a text on the page: the site shows it without a mark, and any component can show it
 * its own way. So it has to be there word for word, and only once.
 */
export function placeOf(
	scope: Element[],
	text: string,
	tags: string[] | undefined,
): HTMLElement | undefined {
	if (bare(text) === '') return undefined;
	const fits = (element: Element) => {
		if (!(element instanceof HTMLElement) || bare(element.textContent) !== bare(text)) return false;
		if (!tags) return element.childElementCount === 0;
		return [...element.children].map(({ tagName }) => tagName.toLowerCase()).join() === tags.join();
	};
	const found = scope
		.flatMap((element) => [element, ...element.querySelectorAll('*')])
		.filter(fits);
	return found.length === 1 ? (found[0] as HTMLElement) : undefined;
}
export const elementsInside = (range: Range): Element[] =>
	[...range.startContainer.childNodes]
		.slice(range.startOffset, range.endOffset)
		.filter((node): node is Element => node instanceof Element);
