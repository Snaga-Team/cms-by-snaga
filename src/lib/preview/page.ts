import { canvas } from './editing.svelte.ts';
import { levelsAt } from './elements.ts';
import { DEMO_MARK, receive, send, type FromPage, type ToPage } from './messages.ts';
import { Appearance } from './page/appearance.ts';
import { Look } from './page/look.ts';
import { Places, type Now } from './page/places.ts';
import { isFine, refresher } from './page/refresh.ts';
import { Typing } from './page/typing.ts';

/**
 * Runs in the page of the site, inside the editor. Returns what ends it. The parts are in `page/`,
 * and here are the clicks, the keys and the messages that reach them.
 */
export function connect(editor: Window): () => void {
	const tell = (message: FromPage) => send(editor, message);
	const ending = new AbortController();
	const now: Now = { interactive: false, how: undefined, selected: undefined };
	const places = new Places(now);
	const appearance = new Appearance(now, places);
	const typing = new Typing(places, tell);
	const refresh = refresher((ok) => {
		typing.settle();
		if (!ending.signal.aborted) tell({ type: 'refreshed', ok });
	});

	/** The page looks the same, but nothing in it works: a click chooses a field. */
	function block(event: Event) {
		const target = event.target instanceof Element ? event.target : undefined;
		if (now.interactive) {
			// A component that is tried works, but it does not lead away from its page.
			const leads =
				event.type === 'submit' || target?.closest('a[href]:not([href^="#"])') != undefined;
			if (leads && target?.closest(`[${DEMO_MARK}]`)) event.preventDefault();
			return;
		}
		event.preventDefault();
		event.stopImmediatePropagation();
		if (typing.has(target)) return;
		const isDirect = event instanceof MouseEvent && (event.ctrlKey || event.metaKey);
		if (event.type === 'click') {
			typing.finish();
			now.selected = places.pathUnder(target, isDirect) ?? places.bodyUnder(target);
			tell({ type: 'select', path: now.selected });
		} else if (event.type === 'dblclick') {
			const around = target ? places.elements.around(target) : [];
			const deeper = around[around.indexOf(places.elements.find(now.selected)?.path ?? '') + 1];
			if (deeper !== undefined && now.how === 'outer') {
				now.selected = deeper;
				tell({ type: 'select', path: now.selected });
			} else if (now.selected !== undefined) {
				tell({ type: 'open', path: now.selected, text: target?.textContent ?? '' });
			}
		}
	}

	function onkeydown(event: KeyboardEvent) {
		const { key, code, ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = event;
		const isUp = event.type === 'keyup';
		look.isMeasuring = event.altKey;
		if (typing.isOn) {
			// The text has a history of its own while the cursor is in it.
			// The editor of a formatted text takes Esc for itself and does nothing with it.
			if (key === 'Escape' && !event.isComposing) {
				event.preventDefault();
				if (!isUp) typing.finish();
				return;
			}
			if (!((ctrl || meta) && code === 'KeyS')) return;
		}
		// The Esc that closes a menu of the site stays there.
		const mayArrange = now.how === 'outer';
		const isOurs = now.interactive
			? key === 'Escape' && !event.defaultPrevented
			: ctrl || meta
				? [
						'KeyS',
						'KeyZ',
						'KeyY',
						'KeyK',
						...(mayArrange ? ['KeyD', 'KeyC', 'KeyV'] : []),
					].includes(code)
				: (now.how !== undefined && ['Enter', 'Escape', ' '].includes(key)) ||
					(mayArrange && (['Delete', 'Backspace'].includes(key) || code === 'KeyA'));
		if (!isOurs) return;
		event.preventDefault();
		tell({ type: 'key', key, code, ctrl, meta, shift, isUp });
	}

	const look = new Look({ now, places, appearance, isWriting: () => typing.isOn, tell });
	const { signal } = ending;
	const capture = { signal, capture: true };
	addEventListener('click', block, capture);
	addEventListener('dblclick', block, capture);
	addEventListener('auxclick', block, capture);
	addEventListener('submit', block, capture);
	addEventListener('keydown', onkeydown, { signal });
	addEventListener('keyup', onkeydown, { signal });
	addEventListener('pointermove', (event) => look.point(event), capture);
	document.documentElement.addEventListener('pointerleave', look.leave, { signal });
	addEventListener(
		'wheel',
		(event) => {
			if (now.interactive || !now.how || !(event.ctrlKey || event.metaKey)) return;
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
				now.selected = message.path;
				if (message.scroll) places.show(now.selected);
			} else if (message?.type === 'mode') {
				typing.finish();
				now.interactive = message.interactive;
				now.how = message.pick;
				canvas.editing = !now.interactive;
				void appearance.applyEmptied();
				look.restart();
				if (!now.interactive) scrollTo({ top: message.top, behavior: 'instant' });
			} else if (message?.type === 'write') typing.start(message);
			else if (message?.type === 'stop') typing.finish(true);
			else if (message?.type === 'point') {
				tell({ type: 'over', levels: levelsAt(places.elements, message.x, message.y) });
			} else if (message?.type === 'hide') appearance.hide(message.paths);
			else if (message?.type === 'empty') appearance.empty(message.paths);
			else if (message?.type === 'mark') look.marked = message.paths;
			else if (message?.type === 'force') appearance.force(message.forced);
			else if (message?.type === 'states') appearance.showStates(message.states);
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
		places.elements.stop();
		now.interactive = true;
		canvas.editing = false;
		appearance.stop();
		typing.stop();
		look.stop();
		// Another layout, or an error without one, has taken the place of the page.
		tell({ type: 'refreshed', ok: false });
	};
}
