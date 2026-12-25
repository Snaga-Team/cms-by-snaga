/** Grow when something changes outside the list that shows it, such as after Undo or an upload. */
export const changes = $state({
	entries: 0,
	assets: 0,
	collections: 0,
	git: 0,
	taxonomies: 0,
	globals: 0,
	navigation: 0,
	templates: 0,
	sections: 0,
	forms: 0,
});
