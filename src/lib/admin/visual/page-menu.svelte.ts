import { withEdit } from '../../preview/messages.ts';
import type { PreviewTarget } from './SitePreview.svelte';

/** A menu that is edited next to the page that shows it. */
export class PageMenu {
	opened = $state.raw<{ handle: string; locale: string }>();
	title = $state('');
	dirty = $state(false);
	/** Name of the edit that the page shows. A new object each time there is something new. */
	edit = $state.raw<{ name: string }>();

	open(handle: string, locale: string) {
		this.opened = { handle, locale };
		this.title = '';
	}
	close = () => {
		this.opened = undefined;
		this.edit = undefined;
		this.dirty = false;
	};
	/** The page with the menu as it is in the form. */
	on(target: PreviewTarget | undefined): PreviewTarget | undefined {
		if (!this.edit || typeof target !== 'object' || target.href === undefined) return target;
		return { href: withEdit(target.href, this.edit.name) };
	}
}
