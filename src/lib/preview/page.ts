import { goto, refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { tick } from 'svelte';
import { canvas } from './editing.svelte.ts';
import {
	boxOf,
	cellsOf,
	elementsInside,
	levelsAt,
	PageElements,
	pick,
	placeOf,
} from './elements.ts';
import {
	BODY_MARK,
	DEMO_MARK,
	EMPTY_MARK,
	FIELD_MARK,
	HIDDEN_MARK,
	receive,
	send,
	type Box,
	type Forced,
	type FromPage,
	type Gaze,
	type Pick,
	type ToPage,
	type Waiting,
} from './messages.ts';
import { STATE_MARK } from '../styles.ts';
import { States } from './states.ts';
import { Writing } from './writing.ts';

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

const boxesOf = (elements: Element[]): Box[] =>
	elements
		.map((element) => element.getBoundingClientRect())
		.filter(({ width, height }) => width > 0 && height > 0)
		.map(({ x, y, width, height }) => ({ x, y, width, height }));

/** Runs in the page of the site, inside the editor. Returns what ends it. */
export function connect(editor: Window): () => void {
	const tell = (message: FromPage) => send(editor, message);
	const isFine = () => page.error === null;
	const ending = new AbortController();
	let interactive = false;
	/** Undefined: there is no canvas around, only a form beside the page. */
	let how: Pick | undefined;
	let selected: string | undefined;
	/** What the pointer is on. */
	let under: Element | undefined;
	let pointer = { x: 0, y: 0 };
	let isMeasuring = false;
	const elements = new PageElements();
	const states = new States();

	let hidden: string[] = [];
	let emptied: string[] = [];
	let marked: string[] = [];
	const style = document.createElement('style');
	style.textContent = `[${HIDDEN_MARK}] { display: none !important; }`;
	const room = document.createElement('style');
	room.textContent = ROOM;
	document.head.append(style, room);
	/** Again and again, because the site makes its elements anew when they change. */
	/** The chosen element can come to the page with it, or go. */
	async function empty() {
		const next = interactive ? [] : emptied;
		if (next.join() === canvas.emptied.join()) return;
		canvas.emptied = next;
		await tick();
		show(selected);
	}
	function hide() {
		const wanted = new Set(
			(interactive ? [] : hidden).flatMap((path) => {
				const found = elements.find(path);
				return found?.path === path ? elementsInside(found.range) : [];
			}),
		);
		for (const element of document.querySelectorAll(`[${HIDDEN_MARK}]`)) {
			if (!wanted.has(element)) element.removeAttribute(HIDDEN_MARK);
		}
		for (const element of wanted) element.setAttribute(HIDDEN_MARK, '');
	}

	/** Only on the canvas, where elements are added. A visitor sees nothing of it. */
	function findEmpty(): Waiting[] {
		const found = new Map<Element, string>();
		for (const element of how === 'outer' && !interactive ? document.querySelectorAll(EMPTY) : []) {
			// Those of a shared section have no marks, and nothing is added to them here.
			const at = elements.find(elements.around(element).at(-1));
			if (at && elementsInside(at.range).includes(element)) found.set(element, at.path);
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

	let forced: Forced | undefined;
	function force() {
		const wanted = !interactive && forced ? document.querySelector(`.${forced.mark}`) : null;
		for (const element of document.querySelectorAll(`[${STATE_MARK}]`)) {
			if (element !== wanted) element.removeAttribute(STATE_MARK);
		}
		if (forced) wanted?.setAttribute(STATE_MARK, forced.state);
	}

	const isBody = (path: string | undefined) =>
		path !== undefined && document.body.getAttribute(BODY_MARK) === path;
	const findMarked = (path: string | undefined) =>
		path === undefined ? [] : elementsOf(path, [...document.querySelectorAll(`[${FIELD_MARK}]`)]);
	function boxesAt(path: string | undefined): Box[] {
		if (isBody(path)) return boxesOf([document.body]);
		const element = elements.find(path);
		return element ? boxOf(element.range) : boxesOf(findMarked(path));
	}
	/** Only of the thing itself, and not of what is around it. */
	function placeAt(path: string): Box | undefined {
		if (path === '') return boxesOf([document.documentElement])[0];
		if (isBody(path)) return boxesOf([document.body])[0];
		const element = elements.find(path);
		if (element?.path === path) return boxOf(element.range)[0];
		return boxesOf(findMarked(path).filter((one) => pathOf(one) === path))[0];
	}
	const partOf = (at: number, from: number, size: number) =>
		size > 0 ? Number(Math.min(1, Math.max(0, (at - from) / size)).toFixed(4)) : 0;
	function gazeNow(): Gaze {
		const { scrollHeight } = document.documentElement;
		const centre = partOf(scrollY + innerHeight / 2, 0, scrollHeight);
		if (!under?.isConnected) return { centre };
		const inner = elements.around(under).at(-1) ?? '';
		const own = inner === '' ? undefined : placeAt(inner);
		const box = own ?? placeAt('');
		if (!box) return { centre };
		return {
			centre,
			pointer: {
				path: own ? inner : '',
				x: partOf(pointer.x, box.x, box.width),
				y: partOf(pointer.y, box.y, box.height),
			},
		};
	}
	/** An element of the page, or a field that the site has marked. */
	function pathUnder(target: Element | undefined, isDirect = false): string | undefined {
		const around = target ? elements.around(target) : [];
		if (around.length > 0)
			return pick(around, elements.chain(selected), (!isDirect && how) || 'inner');
		const marked = markedAt(target ?? null);
		return marked && pathOf(marked);
	}

	/** Free room of the page. The header of the site is not a part of it. */
	const bodyUnder = (target: Element | undefined) =>
		how === 'outer' && target && elements.isAroundAll(target)
			? (document.body.getAttribute(BODY_MARK) ?? undefined)
			: undefined;

	// ——— Refresh ———

	let wanted: string | undefined;
	let running = false;
	/** Edits that come during a refresh are shown together by the next one. */
	async function refresh(href: string) {
		wanted = href;
		if (running) return;
		running = true;
		let ok = true;
		while (wanted !== undefined) {
			const url: URL = new URL(wanted, location.origin);
			wanted = undefined;
			const isHere = url.pathname === location.pathname && url.search === location.search;
			try {
				// Without a reload, so the scroll and what the site has opened stay.
				await (isHere
					? refreshAll()
					: goto(url, { replace: true, reset: false, refreshAll: true }));
				ok = isFine();
			} catch {
				ok = false;
			}
		}
		running = false;
		settle();
		if (!ending.signal.aborted) tell({ type: 'refreshed', ok });
	}

	// ——— Selection ———

	function show(path: string | undefined) {
		// It is there wherever the page stands.
		if (isBody(path)) return;
		const [box] = boxesAt(path);
		if (!box) return;
		const { y: top, height } = box;
		const bottom = top + height;
		if (top >= 0 && bottom <= innerHeight) return;
		// `scrollIntoView` would move the editor too.
		const margin = height < innerHeight ? (innerHeight - height) / 2 : 16;
		scrollTo({ top: scrollY + top - margin });
	}
	/** The page looks the same, but nothing in it works: a click chooses a field. */
	function block(event: Event) {
		const target = event.target instanceof Element ? event.target : undefined;
		if (interactive) {
			// A component that is tried works, but it does not lead away from its page.
			const leads =
				event.type === 'submit' || target?.closest('a[href]:not([href^="#"])') != undefined;
			if (leads && target?.closest(`[${DEMO_MARK}]`)) event.preventDefault();
			return;
		}
		event.preventDefault();
		event.stopImmediatePropagation();
		if (writing?.place.contains(target ?? null)) return;
		const isDirect = event instanceof MouseEvent && (event.ctrlKey || event.metaKey);
		if (event.type === 'click') {
			finish();
			selected = pathUnder(target, isDirect) ?? bodyUnder(target);
			tell({ type: 'select', path: selected });
		} else if (event.type === 'dblclick') {
			const around = target ? elements.around(target) : [];
			const deeper = around[around.indexOf(elements.find(selected)?.path ?? '') + 1];
			if (deeper !== undefined && how === 'outer') {
				selected = deeper;
				tell({ type: 'select', path: selected });
			} else if (selected !== undefined) {
				tell({ type: 'open', path: selected, text: target?.textContent ?? '' });
			}
		}
	}

	// ——— Typing on the page ———

	let writing: Writing | undefined;
	/** What was typed stays on the page until the site shows it itself. */
	let ended: Writing | undefined;
	let settling: ReturnType<typeof setTimeout> | undefined;
	function settle() {
		clearTimeout(settling);
		ended?.restore();
		ended = undefined;
	}
	function finish(isAsked = false) {
		if (!writing) return;
		// The editor takes its formatted text away first, and asks then.
		if (writing.isRich && !isAsked) return tell({ type: 'written' });
		settle();
		writing.stop();
		ended = writing;
		writing = undefined;
		settling = setTimeout(settle, 2000);
		tell({ type: 'written' });
	}
	function write({ path, text, isLong, tags }: Extract<ToPage, { type: 'write' }>) {
		finish(true);
		settle();
		const element = elements.find(path);
		const place = placeOf(element ? elementsInside(element.range) : findMarked(path), text, tags);
		if (place) {
			writing = new Writing({
				place,
				isLong,
				isRich: tags !== undefined,
				ontype: (text) => tell({ type: 'typed', text }),
				onend: () => finish(),
			});
		}
		tell({ type: 'writing', ok: place !== undefined });
	}
	function onkeydown(event: KeyboardEvent) {
		const { key, code, ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = event;
		const isUp = event.type === 'keyup';
		isMeasuring = event.altKey;
		if (writing) {
			// The text has a history of its own while the cursor is in it.
			// The editor of a formatted text takes Esc for itself and does nothing with it.
			if (key === 'Escape' && !event.isComposing) {
				event.preventDefault();
				if (!isUp) finish();
				return;
			}
			if (!((ctrl || meta) && code === 'KeyS')) return;
		}
		// The Esc that closes a menu of the site stays there.
		const mayArrange = how === 'outer';
		const isOurs = interactive
			? key === 'Escape' && !event.defaultPrevented
			: ctrl || meta
				? [
						'KeyS',
						'KeyZ',
						'KeyY',
						'KeyK',
						...(mayArrange ? ['KeyD', 'KeyC', 'KeyV'] : []),
					].includes(code)
				: (how !== undefined && ['Enter', 'Escape', ' '].includes(key)) ||
					(mayArrange && (['Delete', 'Backspace'].includes(key) || code === 'KeyA'));
		if (!isOurs) return;
		event.preventDefault();
		tell({ type: 'key', key, code, ctrl, meta, shift, isUp });
	}

	/** Each frame, because anything can move an element: a scroll, a picture, an animation. */
	let last = '';
	let lastGaze = '';
	let frame = requestAnimationFrame(function look() {
		frame = requestAnimationFrame(look);
		if (hidden.length > 0) hide();
		if (forced) force();
		states.apply();
		const empty = findEmpty();
		if (interactive) return;
		const hovered = under?.isConnected ? pathUnder(under) : undefined;
		const view: FromPage = {
			type: 'view',
			top: scrollY,
			selected: boxesAt(selected),
			hovered: writing ? [] : boxesAt(hovered),
			marked: marked.flatMap((path) => {
				const box = placeAt(path);
				return box ? [{ path, box }] : [];
			}),
			empty,
			isMeasuring,
		};
		const gaze: FromPage = { type: 'gaze', width: innerWidth, gaze: gazeNow() };
		const place = JSON.stringify(gaze);
		if (place !== lastGaze) {
			lastGaze = place;
			tell(gaze);
		}
		const text = JSON.stringify(view);
		if (text === last) return;
		last = text;
		tell(view);
	});

	const { signal } = ending;
	const capture = { signal, capture: true };
	addEventListener('click', block, capture);
	addEventListener('dblclick', block, capture);
	addEventListener('auxclick', block, capture);
	addEventListener('submit', block, capture);
	addEventListener('keydown', onkeydown, { signal });
	addEventListener('keyup', onkeydown, { signal });
	addEventListener(
		'pointermove',
		({ target, altKey, clientX, clientY }) => {
			pointer = { x: clientX, y: clientY };
			under = target instanceof Element ? target : undefined;
			isMeasuring = altKey;
		},
		capture,
	);
	document.documentElement.addEventListener('pointerleave', () => (under = undefined), { signal });
	addEventListener(
		'wheel',
		(event) => {
			if (interactive || !how || !(event.ctrlKey || event.metaKey)) return;
			event.preventDefault();
			tell({ type: 'zoom', delta: event.deltaY });
		},
		{ ...capture, passive: false },
	);
	addEventListener(
		'message',
		(event) => {
			const message = receive<ToPage>(event, editor);
			if (message?.type === 'refresh') void refresh(message.href);
			else if (message?.type === 'select') {
				selected = message.path;
				if (message.scroll) show(selected);
			} else if (message?.type === 'mode') {
				finish();
				({ interactive, pick: how } = message);
				canvas.editing = !interactive;
				void empty();
				under = undefined;
				last = '';
				lastGaze = '';
				if (!interactive) scrollTo({ top: message.top, behavior: 'instant' });
			} else if (message?.type === 'write') write(message);
			else if (message?.type === 'stop') finish(true);
			else if (message?.type === 'point') {
				tell({ type: 'over', levels: levelsAt(elements, message.x, message.y) });
			} else if (message?.type === 'hide') {
				hidden = message.paths;
				hide();
			} else if (message?.type === 'empty') {
				emptied = message.paths;
				void empty();
			} else if (message?.type === 'mark') marked = message.paths;
			else if (message?.type === 'force') {
				({ forced } = message);
				force();
			} else if (message?.type === 'states') states.show(message.states);
			else if (message?.type === 'scroll') scrollBy({ top: message.by, behavior: 'instant' });
			else if (message?.type === 'look') {
				const middle = message.centre * document.documentElement.scrollHeight;
				scrollTo({ top: middle - innerHeight / 2, behavior: 'instant' });
			}
		},
		{ signal },
	);
	tell({ type: 'ready', ok: isFine() });

	return () => {
		ending.abort();
		elements.stop();
		hidden = [];
		hide();
		forced = undefined;
		force();
		states.show([]);
		interactive = true;
		canvas.editing = false;
		canvas.emptied = [];
		findEmpty();
		style.remove();
		room.remove();
		clearTimeout(settling);
		cancelAnimationFrame(frame);
		// Another layout, or an error without one, has taken the place of the page.
		tell({ type: 'refreshed', ok: false });
	};
}
