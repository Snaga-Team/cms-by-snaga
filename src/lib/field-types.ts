import { ADVANCED } from './indexing.ts';

/** Widths of a field in the form, in percent. 33 and 66 are thirds. */
export const WIDTHS = [25, 33, 50, 66, 75, 100] as const;
export type Width = (typeof WIDTHS)[number];

export const CONTENT = 'content';
export const SIDEBAR = 'sidebar';
/** The section of the Content tab that is always there. */
export const MAIN = 'main';

export const codeLanguages = [
	'plain',
	'html',
	'css',
	'javascript',
	'typescript',
	'json',
	'yaml',
	'markdown',
	'sql',
	'bash',
	'php',
	'python',
] as const;

export const textFormats = ['email', 'url', 'phone'] as const;

interface TypeInfo {
	label: string;
	group: string;
	/** Help and lines store nothing. */
	hasValue: boolean;
	/** The default width of the field. */
	width: Width;
}
const type = (label: string, group: string, width: Width = 50, hasValue = true): TypeInfo => ({
	label,
	group,
	hasValue,
	width,
});

/** In the order of the Add field dialog. */
export const fieldTypes = {
	text: type('Text', 'Basic'),
	textarea: type('Textarea', 'Basic', 100),
	rich_text: type('Rich Text', 'Basic', 100),
	number: type('Number', 'Basic'),
	toggle: type('Toggle', 'Basic'),
	select: type('Select', 'Basic'),
	radio: type('Radio', 'Basic'),
	checkboxes: type('Checkboxes', 'Basic'),
	date: type('Date', 'Date & Time'),
	time: type('Time', 'Date & Time'),
	datetime: type('Date & Time', 'Date & Time'),
	assets: type('Assets', 'Media', 100),
	link: type('Link', 'Media', 100),
	entries: type('Entries', 'Relationships', 100),
	taxonomy: type('Taxonomy', 'Relationships', 100),
	users: type('Users', 'Relationships'),
	forms: type('Forms', 'Relationships'),
	group: type('Group', 'Structure', 100),
	repeater: type('Repeater', 'Structure', 100),
	/** Only for components: a section says which menu it has. */
	menu: type('Menu', 'Structure'),
	/** Only for `collection_list`: whose entries it shows. */
	collection: type('Collection', 'Relationships'),
	/** Only there too: terms of any taxonomy that the entries of the collection have. */
	collection_terms: type('Terms', 'Relationships'),
	visual_editor: type('Visual Editor', 'Structure', 100),
	color: type('Color', 'Advanced'),
	code: type('Code', 'Advanced', 100),
	json: type('JSON', 'Advanced', 100),
	instructions: type('Instructions', 'Interface', 100, false),
	divider: type('Divider', 'Interface', 100, false),
} as const satisfies Record<string, TypeInfo>;
export type FieldType = keyof typeof fieldTypes;

/** What a blueprint can have. */
export const offeredTypes = (Object.keys(fieldTypes) as FieldType[]).filter(
	(one) => !['menu', 'collection', 'collection_terms'].includes(one),
);

export const infoOf = (name: string): TypeInfo | undefined =>
	Object.hasOwn(fieldTypes, name) ? fieldTypes[name as FieldType] : undefined;

/** Without a width of its own a field takes the usual one of its type: a single file takes a half. */
export function widthOf(field: {
	type: string;
	width?: Width | undefined;
	max?: unknown;
	originalType?: string;
}): Width {
	if (field.width) return field.width;
	if ((field.type === 'assets' || field.type === 'taxonomy') && field.max === 1) return 50;
	return infoOf(field.type)?.width ?? 100;
}

export interface Section {
	handle: string;
	label: string;
	instructions?: string | undefined;
	conditions?: import('./conditions.ts').Condition[] | undefined;
}
export interface Tab {
	handle: string;
	label: string;
	sections: Section[];
}

export const plainSections = (): Section[] => [{ handle: MAIN, label: 'Main' }];

/** For a blueprint whose file says nothing about the layout. */
export const plainTabs = (hasSidebar: boolean): Tab[] => [
	{ handle: CONTENT, label: 'Content', sections: plainSections() },
	...(hasSidebar
		? [{ handle: SIDEBAR, label: 'Sidebar', sections: [{ handle: SIDEBAR, label: 'Sidebar' }] }]
		: []),
];

/** The first section of the Content tab takes a field without a place, so none is ever lost. */
export function sectionOf(tabs: readonly Tab[], field: { section?: string | undefined }): string {
	const all = tabs.flatMap(({ sections }) => sections);
	const own = all.find(({ handle }) => handle === field.section);
	return (own ?? all[0])?.handle ?? MAIN;
}

/** The tab with what search engines show of a page. The site can add sections to it in the blueprint. */
export const SEO_TAB = 'seo';
/** Its first section. No blueprint can have such a handle. */
export const SEARCH = '@search';
/** What an entry or a term says itself. Empty ones follow the settings of SEO. */
export const seoHandles = ['meta_title', 'meta_description'] as const;
export type SeoHandle = (typeof seoHandles)[number];

/** The section of an entry with what social networks show. */
export const SOCIAL = '@social';
/** For Open Graph, and for X where it differs. */
export const socialTexts = [
	'social_title',
	'social_description',
	'x_title',
	'x_description',
] as const;
export const socialImages = ['social_image', 'x_image'] as const;
export type SocialText = (typeof socialTexts)[number];
export type SocialImage = (typeof socialImages)[number];
export const socialHandles = [
	'social_title',
	'social_description',
	'social_image',
	'x_title',
	'x_description',
	'x_image',
] as const satisfies readonly (SocialText | SocialImage)[];

/** What stands behind an empty text on the same level: X repeats Open Graph, Open Graph repeats SEO. */
const followed: Record<string, SeoHandle | SocialText | undefined> = {
	social_title: 'meta_title',
	social_description: 'meta_description',
	x_title: 'social_title',
	x_description: 'social_description',
} satisfies Record<SocialText, SeoHandle | SocialText>;
/** The text itself and those that it repeats, in the order of use. */
export function followedFrom(handle: string): string[] {
	const next = followed[handle];
	return next ? [handle, ...followedFrom(next)] : [handle];
}

/** Puts the tab before the sidebar, or the section into the tab of the blueprint. */
export function withSeoTab(tabs: readonly Tab[], isEntry = false): Tab[] {
	const own = [
		{ handle: SEARCH, label: 'Search appearance' },
		...(isEntry
			? [
					{ handle: SOCIAL, label: 'Social sharing' },
					{ handle: ADVANCED, label: 'Advanced' },
				]
			: []),
	];
	if (tabs.some(({ handle }) => handle === SEO_TAB)) {
		return tabs.map((tab) =>
			tab.handle === SEO_TAB ? { ...tab, sections: [...own, ...tab.sections] } : tab,
		);
	}
	const end = tabs.findIndex(({ handle }) => handle === SIDEBAR);
	const tab = { handle: SEO_TAB, label: 'SEO', sections: own };
	return tabs.toSpliced(end < 0 ? tabs.length : end, 0, tab);
}

/**
 * Fields that say how the page of an entry is laid out: the template, which only a page can choose, and
 * its variant. They are system fields and stand apart from the others in the form.
 */
export const layoutHandles: readonly string[] = ['template', 'layout'];
export const isLayoutField = ({
	handle,
	system,
}: {
	handle: string;
	system?: boolean | undefined;
}) => system === true && layoutHandles.includes(handle);

export interface FieldError {
	handle: string;
	message: string;
	/** For an element of a page: its property, which `handle` does not name. */
	prop?: string;
	/** The mistake is in where the value comes from. */
	isBinding?: boolean;
}
