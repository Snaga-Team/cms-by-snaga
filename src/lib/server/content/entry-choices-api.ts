import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { notFound } from '../responses.ts';
import { originOf } from './entry-files.ts';
import { findEntries } from './related.ts';

/** `GET entries/choices`. The rights to view each entry are checked for every one. */
export async function handleEntryChoicesApi({
	project,
	access,
	request,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'request' | 'query'>): Promise<Response> {
	const locale = query.get('locale') ?? originOf(project);
	const isSite = project.config.sites.some((site) => site.locale === locale);
	if (request.method !== 'GET' || !isSite) return notFound();
	return json(await findEntries(project, access, locale, query));
}
