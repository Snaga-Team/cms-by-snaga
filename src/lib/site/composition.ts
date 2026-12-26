/** An element of the page with everything that its component needs. */
export interface SiteNode {
	id: string;
	/** Handle of the component. */
	component: string;
	/** Name of the component, for messages in a preview. */
	label: string;
	/** Undefined for a component that is gone. */
	props: Record<string, unknown> | undefined;
	slots: Record<string, SiteNode[]>;
	/** Classes of its parts, by the name of the part. */
	styles?: Record<string, string>;
	/**
	 * Only in the editor, for elements that are edited there: the name of the field. They are marked
	 * with it, and what is broken says so.
	 */
	mark?: string | undefined;
	/** Only in the form of a global set: the handle of the shared section that stands here. */
	section?: string;
}

export interface SiteComposition {
	nodes: SiteNode[];
	/** Styles that people gave to the elements. The CMS has checked every value. */
	css?: string;
	/** Only in the editor: the name of the field that holds the page. */
	mark?: string;
}

/** Variables of the theme as CSS. The CMS has checked every value. */
export interface SiteTheme {
	css: string;
}
