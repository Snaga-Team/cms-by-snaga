import { z } from 'zod';

/** Widgets of Dashboard. The order is that of the library. `widths`: columns out of four. */
export const widgets = {
	recent: { title: 'Recent entries', widths: [2, 3, 4], width: 2 },
	attention: { title: 'Needs attention', widths: [1, 2], width: 1 },
	unfinished: { title: 'Continue editing', widths: [1, 2], width: 1 },
	live: { title: 'Live sessions', widths: [1, 2], width: 1 },
	submissions: { title: 'Form submissions', widths: [1, 2], width: 1 },
	seo: { title: 'SEO warnings', widths: [1, 2], width: 1 },
	git: { title: 'Git', widths: [1, 2], width: 1 },
	updates: { title: 'Updates', widths: [1, 2], width: 1 },
	actions: { title: 'Quick actions', widths: [1, 2, 3, 4], width: 4 },
	entries: { title: 'Entries', widths: [1], width: 1 },
	published: { title: 'Published', widths: [1], width: 1 },
	assets: { title: 'Assets', widths: [1], width: 1 },
	outdated: { title: 'Outdated translations', widths: [1], width: 1 },
	drafts: { title: 'Drafts', widths: [1], width: 1 },
	breakdown: { title: 'Content breakdown', widths: [1, 2], width: 1 },
} as const satisfies Record<string, { title: string; widths: readonly number[]; width: number }>;

export type WidgetType = keyof typeof widgets;
export const widgetTypes = Object.keys(widgets) as WidgetType[];

export const widgetSchema = z
	.strictObject({
		type: z.enum(widgetTypes as [WidgetType]),
		width: z.number().int(),
		/** Handle. Only entries of this collection, for `recent`. */
		collection: z.string().max(100).optional(),
		/** Starts with entries of the person, for `recent`. */
		mine: z.boolean().optional(),
		/** Handle. Only this form, for `submissions`. */
		form: z.string().max(100).optional(),
	})
	.refine(
		({ type, width }) => (widgets[type].widths as readonly number[]).includes(width),
		'This widget cannot be that wide',
	);
export type Widget = z.infer<typeof widgetSchema>;

/** Each widget is there once. */
export const layoutSchema = z
	.array(widgetSchema)
	.refine(
		(layout) => new Set(layout.map(({ type }) => type)).size === layout.length,
		'A widget is there twice',
	);

export const newWidget = (type: WidgetType): Widget => ({ type, width: widgets[type].width });

/** Until the person makes their own. */
export const defaultLayout = (
	[
		'entries',
		'assets',
		'outdated',
		'drafts',
		'actions',
		'recent',
		'attention',
		'unfinished',
		'submissions',
		'live',
		'git',
		'updates',
	] as const
).map(newWidget);

/** Has something to set in the layout. */
export const isConfigurable = (type: WidgetType) => widgets[type].widths.length > 1;

export const setupSteps = ['languages', 'domain', 'email'] as const;
export type SetupStep = (typeof setupSteps)[number];
