import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { can, canSection, readAccess } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import type { Auth } from '../access/auth.ts';
import type { EntryRef, Project } from '../content/entry-types.ts';
import { readSaved, type PreviewedEntry } from './preview.ts';
import { previewAt, type PreviewRequest } from './preview-request.ts';
import { apiError, notFound, readBody } from '../responses.ts';
import type { ShareLink } from './share-links.ts';
import type { CreatedShare, ShareView } from './share-types.ts';

/** Before the id of a link, where a preview has the name of an entry. */
const SHARED = '~';
const cookieOf = (id: string) => `snaga-share-${id}`;
const SHARE_DAYS = [1, 7, 30] as const;

const createSchema = z.strictObject({
	locale: z.string(),
	days: z.union(SHARE_DAYS.map((days) => z.literal(days))).default(7),
	password: z
		.string()
		.min(8, 'Use at least 8 characters')
		.max(128, 'Use at most 128 characters')
		.optional(),
});
const revokeSchema = z.strictObject({ locale: z.string(), id: z.string() });
const openSchema = z.strictObject({
	token: z.string().max(200),
	password: z.string().max(128).optional(),
});

type People = Pick<Auth, 'account' | 'shares'>;

/** What the link shows now. It shows no more than the person who made it may see and share. */
async function readShared(
	project: Project,
	people: People,
	{ creator, ref }: ShareLink,
): Promise<(PreviewedEntry & { access: Access }) | undefined> {
	const account = people.account(creator);
	if (!account || account.disabled) return undefined;
	const access = await readAccess(project.root, account);
	if (!can(access, 'edit', ref.collection, ref.locale)) return undefined;
	const saved = await readSaved(project, access, ref);
	return saved && { ...saved, access };
}

/** `GET`, `POST` and `DELETE …/entries/<key>/shares`. The caller has checked the right to edit. */
export async function handleSharesApi(
	project: Project,
	access: Access,
	people: People,
	request: Request,
	target: Omit<EntryRef, 'locale'>,
	userId: string,
	refuse: (locale: string) => Response | undefined,
): Promise<Response> {
	const list = (ref: EntryRef): ShareView[] =>
		people.shares.list(ref).map(({ id, created, expires, hasPassword, creator }) => ({
			id,
			created,
			expires,
			hasPassword,
			creator: people.account(creator)?.name ?? '',
		}));
	if (request.method === 'GET') {
		const ref = { ...target, locale: new URL(request.url).searchParams.get('locale') ?? '' };
		const refused = refuse(ref.locale);
		if (refused) return refused;
		return (await readSaved(project, access, ref)) ? json(list(ref)) : notFound();
	}
	if (request.method === 'POST') {
		const body = await readBody(request, createSchema);
		if (body.response) return body.response;
		const { locale, days, password } = body.data;
		const ref = { ...target, locale };
		const refused = refuse(locale);
		if (refused) return refused;
		const saved = await readSaved(project, access, ref);
		if (!saved) return notFound();
		if (!saved.address) {
			return apiError(409, 'no-address', 'Save the entry with a slug first: it has no address yet');
		}
		const { token } = await people.shares.create(ref, userId, days, password);
		const url = `${new URL(request.url).origin}/admin/shared#${token}`;
		return json({ url, links: list(ref) } satisfies CreatedShare, { status: 201 });
	}
	if (request.method === 'DELETE') {
		const body = await readBody(request, revokeSchema);
		if (body.response) return body.response;
		const { locale, id } = body.data;
		const ref = { ...target, locale };
		const refused = refuse(locale);
		if (refused) return refused;
		return people.shares.revoke(ref, id) ? json(list(ref)) : notFound();
	}
	return notFound();
}

/** `POST /admin/api/shared`: open to everyone who has a link. */
export async function handleSharedApi(
	project: Project,
	people: People,
	request: Request,
): Promise<Response> {
	if (request.method !== 'POST') return notFound();
	const body = await readBody(request, openSchema);
	if (body.response) return body.response;
	const link = people.shares.find(body.data.token);
	const shown = link && (await readShared(project, people, link));
	// One answer for a link that is over, for a page that is gone and for a made-up link.
	if (!link || !shown?.address) return notFound();
	const opened = await people.shares.unlock(link.id, body.data.password);
	if (opened === 'missing') return notFound();
	if (opened === 'locked') return apiError(403, 'password', 'This link needs a password');
	if (opened === 'limited') {
		return apiError(429, 'limited', 'Too many attempts. Try again in a minute.');
	}
	if (opened === 'wrong') {
		const message = 'This password is not right';
		return apiError(422, 'invalid', message, { errors: [{ handle: 'password', message }] });
	}
	const response = json({ href: previewAt(shown.address, `${SHARED}${link.id}`) });
	const seconds = Math.max(0, Math.floor((Date.parse(link.expires) - Date.now()) / 1000));
	const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
	response.headers.append(
		'set-cookie',
		`${cookieOf(link.id)}=${opened.pass}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure}`,
	);
	return response;
}

export const isShareId = (id: string) => id.startsWith(SHARED);

/** What a visitor with an opened link sees. The link and its maker are checked at every request. */
export async function findShared(
	project: Project,
	people: People,
	headers: Headers,
	id: string,
): Promise<Omit<PreviewRequest, 'id' | 'pathname'> | undefined> {
	const shareId = id.slice(SHARED.length);
	const start = `${cookieOf(shareId)}=`;
	const pass = headers
		.get('cookie')
		?.split(/;\s*/)
		.find((one) => one.startsWith(start))
		?.slice(start.length);
	const link = people.shares.opened(shareId, pass);
	const shown = link && (await readShared(project, people, link));
	if (!shown) return undefined;
	return {
		entry: shown.entry,
		edits: [],
		seesGlobals: canSection(shown.access, 'globals', 'view'),
		isShared: true,
	};
}
