export interface NotificationView {
	id: string;
	kind: NotificationKind;
	actor: string;
	title: string;
	/** The collection, and the locale when the site has several. */
	place: string;
	/** Path after `/admin/`. */
	path: string;
	unread: boolean;
	created: string;
}

/** `request` waits for a decision of the recipient, the others tell the result to the requester. */
export type NotificationKind = 'request' | 'approved' | 'changes' | 'published' | ImportNews;

/** Of many entries at once. `import-review` goes to the reviewer. */
export type ImportNews = 'import-done' | 'import-stopped' | 'import-review';
