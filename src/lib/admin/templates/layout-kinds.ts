import type { DeletedThings } from '../../server/taxonomies/taxonomies-types.ts';

/** Words and addresses of what `templates-api.ts` on the server treats alike. */
export const layoutKinds = {
	templates: {
		title: 'Template' as const,
		thing: 'template' as const,
		things: 'templates',
		list: 'Templates',
	},
	sections: {
		title: 'Shared section' as const,
		thing: 'shared section' as const,
		things: 'shared sections',
		list: 'Shared sections',
	},
} satisfies Record<string, { list: DeletedThings['title'] } & Record<string, string>>;
export type LayoutArea = keyof typeof layoutKinds;
