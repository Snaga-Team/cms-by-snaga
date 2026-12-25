import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { adminPath } from '../../admin-path.ts';
import { can, type Access } from '../access/access.ts';
import { listCollections } from '../storage/collections.ts';
import { readEntry, titleOf, type Project } from './entry-files.ts';
import { notFound, readBody } from '../responses.ts';
import type { People } from './review-api.ts';
import type { NotificationView } from './notifications-types.ts';

const readSchema = z.strictObject({ ids: z.array(z.string()).max(100) });

/** The own notifications of the signed-in person. */
export async function handleNotificationsApi({
	project,
	auth: people,
	access,
	userId,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path'> & {
	auth: People;
}): Promise<Response> {
	if (path === 'notifications' && request.method === 'GET') {
		return json(await listNotifications(project, people, access, userId));
	}
	if (path === 'notifications/read' && request.method === 'POST') {
		const body = await readBody(request, readSchema);
		if (body.response) return body.response;
		people.notifications.read(userId, body.data.ids);
		return json({ read: true });
	}
	return notFound();
}

/** Leaves out every entry that is gone or that the person may not see now. */
async function listNotifications(
	project: Project,
	people: People,
	access: Access,
	userId: string,
): Promise<NotificationView[]> {
	const { root, config } = project;
	const latest = people.notifications.latest(userId);
	if (latest.length === 0) return [];
	const collections = await listCollections(root);
	const views = await Promise.all(
		latest.map(async ({ collection: handle, key, locale, actor, ...rest }) => {
			const collection = collections.find((c) => c.handle === handle);
			if (!collection || !config.sites.some((site) => site.locale === locale)) return undefined;
			if (!can(access, 'view', handle, locale)) return undefined;
			// A broken file must not hide the other notifications.
			const entry = await readEntry(project, { collection: handle, key, locale }).catch(
				() => undefined,
			);
			if (!entry) return undefined;
			return {
				...rest,
				actor: (actor && people.account(actor)?.name) ?? 'A deleted user',
				title: titleOf(entry),
				place:
					config.sites.length > 1
						? `${collection.title} · ${locale.toUpperCase()}`
						: collection.title,
				path: `${adminPath(handle, key)}?locale=${encodeURIComponent(locale)}`,
			};
		}),
	);
	return views.filter((view) => view !== undefined);
}
