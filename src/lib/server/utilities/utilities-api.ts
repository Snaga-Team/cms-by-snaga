import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { parseDate } from '@internationalized/date';
import { z } from 'zod';
import { ADMIN, canSection, canTeam } from '../access/access.ts';
import type { Auth } from '../access/auth.ts';
import type { Session } from '../access/access-types.ts';
import { findDates } from '../settings/branding.ts';
import type { Project } from '../content/entry-types.ts';
import { cachedFiles, forgetFiles } from '../storage/files.ts';
import { clearVariants, measureVariants } from '../assets/images.ts';
import { logLevels } from '../log.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import type { OpenSession } from './sessions-types.ts';
import { environmentNow } from '../settings/site-scripts.ts';
import { cmsVersion } from './updates.ts';
import { seesPrivate } from '../access/users-api.ts';
import type { LogPage, SessionRow, UtilitiesView } from './utilities-types.ts';

const caches = ['pictures', 'files'] as const;
export type Cache = (typeof caches)[number];

const clearSchema = z.strictObject({ cache: z.enum(caches) });
const daySchema = z.iso.date();
const logSchema = z.object({
	level: z.enum(logLevels).default('warning'),
	from: daySchema.optional(),
	to: daySchema.optional(),
	before: z.coerce.number().int().positive().optional(),
});

const environment = (): UtilitiesView['environment'] =>
	import.meta.env.DEV && import.meta.env.MODE !== 'test' ? 'development' : environmentNow();

/** Answers `/admin/api/utilities…`. The session is already checked, the rights are not. */
export async function handleUtilitiesApi({
	project: { root },
	auth,
	access,
	session,
	updates,
	request,
	path,
	query,
}: Pick<ApiContext, 'access' | 'updates' | 'request' | 'path' | 'query'> & {
	project: Pick<Project, 'root'>;
	auth: Pick<Auth, 'sessions' | 'log' | 'account'>;
	session: Pick<Session, 'id' | 'user'>;
}): Promise<Response> {
	const { method } = request;
	if (!canSection(access, 'utilities', 'view')) return notFound();
	const mayManage = canSection(access, 'utilities', 'manage');
	// Names of people and when they work: the same right as for this on the page of a user.
	const seesSessions = canTeam(access, 'users', 'view') && seesPrivate(access);

	if (path === 'utilities' && method === 'GET') return json(await describe());
	if (path === 'utilities/updates' && method === 'GET') {
		return json(await updates(query.has('again')));
	}
	if (path === 'utilities/cache' && method === 'POST') {
		if (!mayManage) return forbidden();
		const body = await readBody(request, clearSchema);
		if (body.response) return body.response;
		if (body.data.cache === 'pictures') await clearVariants(root);
		else forgetFiles();
		auth.log.add(
			'info',
			'Cache',
			body.data.cache === 'pictures' ? 'Resized pictures were cleared' : 'Files were cleared',
		);
		return json(await describe());
	}
	if (path === 'utilities/logs' && method === 'GET') return readLog();
	if (path === 'utilities/sessions' && method === 'GET') {
		return seesSessions ? json(auth.sessions.list().map(toRow)) : notFound();
	}
	const [, ended] = /^utilities\/sessions\/([\w-]+)$/.exec(path) ?? [];
	if (ended && method === 'DELETE') {
		if (!seesSessions) return notFound();
		const found = auth.sessions.get(ended);
		if (!found) return notFound();
		if (found.id === session.id) {
			return apiError(409, 'current', 'This is your current session. Use Log out to end it.');
		}
		if (!mayEnd(found)) return forbidden();
		auth.sessions.end(ended);
		auth.log.add('info', 'Sessions', 'A session was ended by an operator');
		return json(auth.sessions.list().map(toRow));
	}
	return notFound();

	async function describe(): Promise<UtilitiesView> {
		return {
			version: cmsVersion,
			node: process.versions.node,
			environment: environment(),
			pictures: await measureVariants(root),
			files: { count: cachedFiles() },
			timeZone: (await findDates(root)).timeZone,
			mayManage,
			seesSessions,
		};
	}

	/** One's own always, and those of others as on the page of a user. */
	function mayEnd({ id, userId }: OpenSession): boolean {
		if (id === session.id) return false;
		if (userId === session.user.id) return true;
		const isAdmin = auth.account(userId)?.roles.includes(ADMIN) ?? false;
		return canTeam(access, 'users', 'end-sessions') && (access.admin || !isAdmin);
	}
	function toRow(row: OpenSession): SessionRow {
		const { id, userName, userAgent, seen } = row;
		return { id, userName, userAgent, seen, isCurrent: id === session.id, mayEnd: mayEnd(row) };
	}

	async function readLog(): Promise<Response> {
		const filter = logSchema.safeParse(Object.fromEntries(query));
		if (!filter.success) return apiError(422, 'invalid', 'This filter is not valid');
		const { level, from, to, before } = filter.data;
		if (from && to && from > to) {
			const errors = [{ handle: 'from', message: 'From must not be later than To' }];
			return apiError(422, 'invalid', 'From must not be later than To', { errors });
		}
		const { timeZone } = await findDates(root);
		const startOf = (day: string, later = 0) =>
			parseDate(day).add({ days: later }).toDate(timeZone).toISOString();
		return json(
			auth.log.list({
				levels: logLevels.slice(0, logLevels.indexOf(level) + 1),
				from: from && startOf(from),
				to: to && startOf(to, 1),
				before,
			}) satisfies LogPage,
		);
	}
}
