import { z } from 'zod';
import type { ApiContext } from '../api-context.ts';
import type { People } from '../content/review-api.ts';
import type { Taxonomy } from './taxonomies.ts';

/** What the handlers of taxonomies get. */
export interface TaxonomiesContext extends Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'request'
> {
	people: Pick<People, 'account'>;
	mayManage: boolean;
	/** Of the site, the origin first. */
	locales: string[];
	origin: string;
}
export interface TaxonomyContext extends TaxonomiesContext {
	taxonomy: Taxonomy;
}

/** By field and locale. */
export const textsSchema = z.record(
	z.string(),
	z.record(z.string(), z.string().trim().max(2000, 'Use up to 2000 characters')),
);
/** Of a term that may not exist yet. */
export const newTermSchema = z.strictObject({ texts: textsSchema });
