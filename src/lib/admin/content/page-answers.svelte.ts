import type { EntryAddress } from '../../api-routes.ts';
import type { PageSeo } from '../../server/content/content-types.ts';
import { api } from '../api.ts';
import type { SharedForm } from '../visual/shared-form.svelte.ts';
import type { PreviewTarget } from '../visual/SitePreview.svelte';

/**
 * What the server says about the page of the working copy: its address and its SEO. Each edit asks
 * again, and answers can come in another order: a late one for an old copy does not replace a newer.
 */
export class PageAnswers {
	readonly #form: Pick<SharedForm, 'synced'>;
	readonly #path: EntryAddress;
	readonly #query: string;
	#located = -1;
	#described = -1;

	target = $state.raw<PreviewTarget>();
	seo = $state.raw<PageSeo>();

	constructor(form: Pick<SharedForm, 'synced'>, path: EntryAddress, locale: string) {
		this.#form = form;
		this.#path = path;
		this.#query = new URLSearchParams({ locale }).toString();
	}

	/** Any edit can change the address, so it is asked for together with every refresh. */
	locate = async () => {
		const copy = this.#form.synced;
		const result = await api('GET', `${this.#path}/preview?${this.#query}`);
		if (copy < this.#located) return;
		this.#located = copy;
		if (result.ok) this.target = result.data;
		// Without a connection the page stays as it is, and the next answer refreshes it.
		else this.target ??= 'unavailable';
	};
	retry = () => {
		this.target = undefined;
		void this.locate();
	};

	/** Without a text of its own the page follows its other fields and the settings of the site. */
	describe = async () => {
		const copy = this.#form.synced;
		const result = await api('GET', `${this.#path}/seo?${this.#query}`);
		if (!result.ok || copy < this.#described) return;
		this.#described = copy;
		this.seo = result.data;
	};
}
