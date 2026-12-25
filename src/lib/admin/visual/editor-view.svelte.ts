import { tick } from 'svelte';
import { MediaQuery } from 'svelte/reactivity';

import { CanvasView } from './canvas-view.svelte.ts';
import { PageMenu } from './page-menu.svelte.ts';
import type { ViewMode } from '../utilities/preferences.ts';

interface Options {
	/** The mode to start with. */
	mode: ViewMode;
	/** The element or the field to start with. */
	selected?: string | undefined;
	/** False: there is no page to edit on, so no Visual. */
	hasVisual: boolean;
	/** Puts the focus in the control of the chosen one. */
	focus: (selected: string | undefined) => unknown;
	/** The person has chosen something else. */
	onchoose?: () => void;
	/** The person has asked for another mode. */
	onmode?: (mode: ViewMode) => void;
}

/**
 * How one editor is looked at: Form, Split or Visual, what is chosen there and the preview.
 * Made while a component starts, one for each editor on the screen.
 */
export class EditorView {
	/** A menu that is edited next to the page. The canvas stays, with its zoom and the element. */
	readonly menu = new PageMenu();
	readonly canvas = new CanvasView();
	/** Two columns do not fit on a narrow screen. */
	readonly #isWide = new MediaQuery('min-width: 64rem');
	readonly #options: Options;

	mode = $state<ViewMode>('form');
	selected = $state<string>();
	/** The site alone, as a visitor uses it. The editor waits behind it. */
	previewing = $state(false);
	/** The menu of the preview. */
	menuOpen = $state(false);

	readonly isSplit = $derived(this.mode === 'split' && this.#isWide.current);
	readonly isVisual: boolean = $derived.by(
		() =>
			this.mode === 'visual' &&
			this.#options.hasVisual &&
			(this.#isWide.current || !!this.menu.opened),
	);
	/** The page of the site is on the screen. */
	readonly seesPage = $derived(this.isSplit || this.isVisual || this.previewing);

	constructor(options: Options) {
		this.#options = options;
		this.mode = options.mode;
		this.selected = options.selected;
	}

	get modes(): [ViewMode, string][] {
		return [
			['form', 'Form'],
			['split', 'Split'],
			...(this.#options.hasVisual ? [['visual', 'Visual'] as [ViewMode, string]] : []),
		];
	}

	/** The person's own choice. */
	choose = (next: string | undefined) => {
		if (next !== this.selected) this.#options.onchoose?.();
		this.selected = next;
	};

	setView = (next: ViewMode) => {
		this.#options.onmode?.(next);
		this.mode = next;
		this.previewing = false;
		// In the fields the chosen one is where the focus is.
		if (next !== 'visual') void this.#options.focus(this.selected);
	};

	closeMenu = async () => {
		this.menu.close();
		await this.#options.focus(this.selected);
	};

	leavePreview = async () => {
		this.previewing = false;
		await tick();
		document.getElementById('preview')?.focus();
	};
}
