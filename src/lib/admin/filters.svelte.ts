import { goto } from '$app/navigation';
import { page } from '$app/state';

/** Filters of a list. The address of the page is their only copy. Call it while a component starts. */
export function useFilters(names: string[]) {
	const params = $derived(page.url.searchParams);
	const get = (name: string) => params.get(name) ?? '';

	function link(changes: Record<string, string>) {
		const next = new URLSearchParams(params.toString());
		// Another filter starts from the first page.
		next.delete('page');
		for (const [name, value] of Object.entries(changes)) {
			if (value) next.set(name, value);
			else next.delete(name);
		}
		return `${page.url.pathname}?${next}`;
	}
	const show = (changes: Record<string, string>, replace = false) =>
		goto(link(changes), { reset: false, replace });

	let typed = $state(page.url.searchParams.get('search') ?? '');
	let typing: ReturnType<typeof setTimeout> | undefined;
	// Back and Clear change the address without typing.
	$effect(() => {
		const value = get('search');
		if (typing === undefined && value !== typed.trim()) typed = value;
	});
	$effect(() => () => clearTimeout(typing));

	return {
		get,
		link,
		show,
		get query() {
			return params.toString();
		},
		get active() {
			return names.some((name) => params.get(name));
		},
		/** Text in the search box. The address follows a moment later. */
		get typed() {
			return typed;
		},
		search(value: string) {
			typed = value;
			clearTimeout(typing);
			typing = setTimeout(() => {
				typing = undefined;
				void show({ search: value.trim() }, get('search') !== '');
			}, 250);
		},
		clear() {
			clearTimeout(typing);
			typing = undefined;
			void show(Object.fromEntries(names.map((name) => [name, ''])));
		},
	};
}
