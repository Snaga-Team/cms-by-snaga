type Check = 'structure' | 'bindings' | 'fields' | 'accessibility' | 'localization' | 'seo';

export interface PageIssue {
	check: Check;
	/** An error stops publishing. */
	kind: 'error' | 'warning';
	/** What to open: a field, an element of a page or its property. */
	path: string;
	message: string;
}
