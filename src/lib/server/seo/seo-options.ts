import { socialTexts } from '../../field-types.ts';

/** Texts of the settings that every locale can have of its own. */
export const seoTexts = ['site_name', 'title', 'description', ...socialTexts] as const;

export type SeoText = (typeof seoTexts)[number];

/** How X shows a page. The first one is used until people choose. */
export const xCards = ['summary_large_image', 'summary'] as const;

export type XCard = (typeof xCards)[number];
