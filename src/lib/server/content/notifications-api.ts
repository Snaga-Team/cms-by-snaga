import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { adminPath } from '../../admin-path.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import type { Auth } from '../access/auth.ts';
import { listCollections } from '../storage/collections.ts';
import { readEntry, titleOf } from './entry-files.ts';
import type { Project } from './entry-types.ts';
import { notFound, readBody } from '../responses.ts';
import type { People } from './review-api.ts';
import { IMPORT_KEY } from './notifications.ts';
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
	auth: People & Pick<Auth, 'imports'>;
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
	people: People & Pick<Auth, 'imports'>,
	access: Access,
	userId: string,
): Promise<NotificationView[]> {
	const { root, config } = project;
	const latest = people.notifications.latest(userId);
	if (latest.length === 0) return [];
	const collections = await listCollections(root);
	const views = await Promise.all(
		latest.map(async ({ collection: handle, key, locale, actor, ...rest }) => {
			// An import can fill several.
			const handles = handle.split(',');
			const own = collections.filter((c) => handles.includes(c.handle));
			// An import that was stopped may not have created its new collection yet.
			const mayMiss =
				key.startsWith(IMPORT_KEY) &&
				people.imports.run(key.slice(IMPORT_KEY.length))?.state === 'stopped';
			if (own.length < handles.length && !mayMiss) return undefined;
			if (!config.sites.some((site) => site.locale === locale)) return undefined;
			if (!handles.every((one) => can(access, 'view', one, locale))) return undefined;
			const titles = own.map(({ title }) => title).join(', ') || 'New collection';
			const place = config.sites.length > 1 ? `${titles} · ${locale.toUpperCase()}` : titles;
			const name = (actor && people.account(actor)?.name) ?? 'A deleted user';
			if (key.startsWith(IMPORT_KEY)) {
				const id = key.slice(IMPORT_KEY.length);
				if (rest.kind === 'import-review') {
					const query = new URLSearchParams({
						status: 'awaiting-review',
						...(handles.length === 1 && { collection: handle }),
						locale,
					});
					return { ...rest, actor: name, title: '', place, path: `entries?${query}` };
				}
				const found = canSection(access, 'import', 'view') && people.imports.get(id);
				return found
					? { ...rest, actor: '', title: found.file, place, path: `import/${id}` }
					: undefined;
			}
			// A broken file must not hide the other notifications.
			const entry = await readEntry(project, { collection: handle, key, locale }).catch(
				() => undefined,
			);
			if (!entry) return undefined;
			return {
				...rest,
				actor: name,
				title: titleOf(entry),
				place,
				path: `${adminPath(handle, key)}?locale=${encodeURIComponent(locale)}`,
			};
		}),
	);
	return views.filter((view) => view !== undefined);
}
