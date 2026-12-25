type Texts = Record<string, string>;

export interface AssetDescription {
	title: Texts;
	description: Texts;
	alt: Texts;
	/** Name of the person who added the file. */
	by: string | undefined;
	/** Sent back with a change: it stops when the description is another one by then. */
	seen: string;
}
