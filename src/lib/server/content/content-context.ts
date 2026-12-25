import type { ApiContext } from '../api-context.ts';
import { can, type Action } from '../access/access.ts';
import type { Collection } from '../storage/collections.ts';
import { listRefs } from './entry-files.ts';
import type { Mailer } from '../access/mail.ts';
import { apiError, notFound } from '../responses.ts';
import type { People } from './review-api.ts';

/** What the person asks for in one collection. */
export interface CollectionContext extends Pick<
	ApiContext,
	'project' | 'access' | 'request' | 'query' | 'userId'
> {
	people: People;
	mailer: Mailer | undefined;
	recheck: ApiContext['recheck'];
	collection: Collection;
	/** All locales of the site. */
	allLocales: string[];
	/** Where the person sees the collection. */
	locales: string[];
	createIn: string | undefined;
	publishIn: string[];
	may: { mayManage: boolean; seesBlueprint: boolean };
}

export interface EntryContext extends CollectionContext {
	key: string;
}

export const refOf = ({ collection, key }: EntryContext) => ({
	collection: collection.handle,
	key,
});

/** Undefined when allowed. A refusal is honest only about things the user can see. */
export function refuse(
	{ access, collection, allLocales }: CollectionContext,
	action: Action,
	locale: string,
): Response | undefined {
	if (!allLocales.includes(locale)) return notFound();
	if (can(access, action, collection.handle, locale)) return undefined;
	return can(access, 'view', collection.handle, locale)
		? apiError(403, 'forbidden', `Your role does not allow this`)
		: notFound();
}

/** In any locale. Someone who sees no version of an entry must not learn that it exists. */
export async function isVisible(
	{ project, access, collection }: CollectionContext,
	key: string,
): Promise<boolean> {
	return (await listRefs(project.root, collection.handle)).some(
		(ref) => ref.key === key && can(access, 'view', collection.handle, ref.locale),
	);
}
