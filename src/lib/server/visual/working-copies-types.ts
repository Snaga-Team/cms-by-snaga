/** Where a person is in the entry, for the others to see. */
export interface Look {
	view: 'form' | 'split' | 'visual';
	/** What is chosen: a field, `<field>.<element>` or `<field>.<element>.<value>`. */
	selected?: string | undefined;
	/** The field with the cursor, or `<field>.<element>.<value>`. */
	editing?: string | undefined;
	/** `<field>.<element>` that the person drags right now. */
	moving?: string | undefined;
	/** Of the window of the site, in CSS pixels. */
	width?: number | undefined;
	/** Id of the account that the person follows. */
	following?: string | undefined;
}

/** What someone has done while the entry was open. */
export interface Activity {
	id: number;
	time: number;
	by: { id: string; name: string };
	locale: string;
	kind:
		| 'joined'
		| 'changed'
		| 'styled'
		| 'added'
		| 'removed'
		| 'moved'
		| 'renamed'
		| 'locked'
		| 'unlocked'
		| 'saved'
		| 'resolved'
		| 'restored'
		| 'published';
	/** What it was done to. */
	path?: string | undefined;
	label?: string | undefined;
}
