import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { adminPath, PAGES, SECTIONS } from '../../admin-path.ts';
import { canSection, canTeam } from '../access/access.ts';
import { collectEntries, type Viewer } from '../dashboard/all-entries.ts';
import { listContainers, readLibrary } from '../assets/assets.ts';
import type { Auth } from '../access/auth.ts';
import { readActions } from '../dashboard/dashboard-api.ts';
import { listSets } from '../globals/globals.ts';
import { errorLog } from '../log.ts';
import { notFound } from '../responses.ts';
import { SECTIONS_KIND } from '../templates/templates.ts';
import { listPeople, seesPrivate } from '../access/users-api.ts';
import type { Found, SearchData } from './search-types.ts';

const logError = errorLog('Disks');

/** What the server looks for. Sections of the admin and actions are found in the browser. */
const foundTypes = ['entries', 'files', 'people'] as const;
export type FoundType = (typeof foundTypes)[number];

const querySchema = z.object({
	search: z.string().max(200).catch(''),
	type: z.enum(foundTypes).optional().catch(undefined),
});
const SHOWN = 5;
const SHOWN_ALONE = 30;

interface Context extends Viewer {
	auth: Pick<Auth, 'users' | 'invitations'>;
}

type SearchRequest = Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'request' | 'path' | 'query'
> & { auth: Context['auth'] & Viewer['people'] };

const fold = (text: string) => text.normalize('NFC').toLowerCase();
/** 0 is the best. Undefined: nothing of it matches. Texts after the title count less. */
function rank(search: string, title: string, ...others: (string | undefined)[]) {
	const at = fold(title).indexOf(search);
	if (at >= 0) return at === 0 ? 0 : 1;
	return others.some((text) => text && fold(text).includes(search)) ? 2 : undefined;
}
interface Ranked extends Found {
	rank: number;
}
const best = (rows: Ranked[], most: number): Found[] =>
	rows
		.toSorted((a, b) => a.rank - b.rank)
		.slice(0, most)
		.map(({ rank: _, ...row }) => row);

/** Answers `GET /admin/api/search`. Open to everyone who is signed in, each part checks its rights. */
export async function handleSearchApi(api: SearchRequest): Promise<Response> {
	const { project, access, auth, userId, request, path, query } = api;
	const context: Context = { project, access, people: auth, auth, userId };
	if (path !== 'search' || request.method !== 'GET') return notFound();
	const { type, ...params } = querySchema.parse(Object.fromEntries(query));
	const search = fold(params.search.trim());
	const most = type ? SHOWN_ALONE : SHOWN;
	// Without a text only the latest entries help, unless the person asks for one type.
	const wants = (one: FoundType) => (type ? type === one : one === 'entries' || search !== '');
	const none = { rows: [], incomplete: false };
	const [entries, files, { create, mayClearCache }] = await Promise.all([
		wants('entries') ? findEntries(context, search) : [],
		wants('files') ? findFiles(context, search) : none,
		readActions(context),
	]);
	const people = wants('people') ? findPeople(context, search) : [];
	return json({
		found: {
			entries: best(entries, most),
			files: best(files.rows, most),
			people: best(people, most),
		},
		incomplete: files.incomplete,
		actions: { create, mayClearCache },
	} satisfies SearchData);
}

/** Pages, entries and shared sections, the ones changed last first. */
async function findEntries(context: Context, search: string): Promise<Ranked[]> {
	const { project, access } = context;
	const rows = (await collectEntries(context, { search })).map((row) => {
		const { collection, collectionTitle, key, locale, title, address, updated } = row;
		const isPage = collection === PAGES;
		const place = address && decodeURI(address);
		return {
			id: `${collection}/${key}`,
			kind: isPage ? ('page' as const) : ('entry' as const),
			title,
			note: [isPage ? 'Page' : collectionTitle, place].filter(Boolean).join(' · '),
			href: `/admin/${adminPath(collection, key)}?locale=${encodeURIComponent(locale)}`,
			// The list has already found it, maybe by a translation.
			rank: rank(search, title) ?? 2,
			updated,
		};
	});
	const found: Ranked[] = rows
		.sort((a, b) => b.updated.localeCompare(a.updated))
		.map(({ updated: _, ...row }) => row);
	if (!search || !canSection(access, 'templates', 'view')) return found;
	for (const { handle, title } of await listSets(project.root, SECTIONS_KIND)) {
		const place = rank(search, title, handle);
		if (place === undefined) continue;
		found.push({
			id: `${SECTIONS}/${handle}`,
			kind: 'section',
			title,
			note: 'Shared section',
			href: `/admin/${adminPath(SECTIONS, handle)}`,
			rank: place,
		});
	}
	return found;
}

async function findFiles({ project, access }: Context, search: string) {
	const rows: (Ranked & { created: string })[] = [];
	let incomplete = false;
	if (!canSection(access, 'assets', 'view')) return { rows, incomplete };
	const find = async (container: Awaited<ReturnType<typeof listContainers>>[number]) => {
		// Typing must not wait for a slow disk.
		const { assets } = await readLibrary(project.root, container, { stale: true });
		for (const { id, name, folder, title, alt, created } of assets) {
			const texts = [...Object.values(title ?? {}), ...Object.values(alt ?? {})];
			const place = rank(search, name, ...texts);
			if (place === undefined) continue;
			rows.push({
				id,
				kind: 'file',
				title: name,
				note: [container.title, ...folder.split('/')].filter(Boolean).join(' / '),
				href: `/admin/assets?${new URLSearchParams({ container: container.handle, file: id })}`,
				rank: place,
				created,
			});
		}
	};
	await Promise.all(
		(await listContainers(project.root)).map((container) =>
			find(container).catch((error: unknown) => {
				// One broken disk must not take the whole search away.
				logError(error);
				incomplete = true;
			}),
		),
	);
	rows.sort((a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id));
	return { rows: rows.map(({ created: _, ...row }): Ranked => row), incomplete };
}

function findPeople({ access, auth }: Context, search: string): Ranked[] {
	if (!canTeam(access, 'users', 'view')) return [];
	// An address that is only searched and not shown could still be guessed letter by letter.
	const showsEmail = seesPrivate(access);
	return listPeople(auth).flatMap(({ id, name, email, account }) => {
		const title = name || (showsEmail ? email : '');
		if (!title) return [];
		const place = rank(search, title, showsEmail ? email : undefined);
		if (place === undefined) return [];
		return {
			id,
			kind: 'person' as const,
			title,
			note: account ? (showsEmail ? email : 'User') : 'Invited',
			// An invitation has no page of its own.
			href: account ? `/admin/users/${id}` : '/admin/users',
			rank: place,
		};
	});
}
