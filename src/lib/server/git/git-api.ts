import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import { can, canSection, canSettings, canTeam } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { TREE_PATH } from '../content/entry-files.ts';
import {
	commitFiles,
	fetchBranch,
	inGitQueue,
	openRepository,
	pushBranch,
	readChanges,
	readCommits,
	readDiff,
	type Repository,
} from './git.ts';
import type { FileChange, GitProblem } from './git-types.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { SCRIPTS_FILE } from '../settings/site-scripts.ts';
import type { People } from '../content/review-api.ts';
import type { GitFile, GitPush, GitRefresh, GitView, PushResult } from './git-types.ts';

const commitSchema = z.strictObject({
	head: z.string(),
	files: z
		.array(z.strictObject({ path: z.string(), seen: z.string() }))
		.min(1, 'Select at least one file')
		.max(10_000),
	title: z
		.string()
		.trim()
		.min(1, 'Title is required')
		.max(200, 'Title is too long')
		.regex(/^[^\p{Cc}]*$/u, 'Use one line'),
	description: z
		.string()
		.trim()
		.max(5000, 'Description is too long')
		.regex(/^[^\0]*$/, 'Remove the invisible characters'),
	skipCi: z.boolean(),
});
const pushSchema = z.strictObject({ head: z.string() });

/** The right to Git opens no contents that the person cannot see elsewhere in the CMS. */
export function maySeeFile(access: Access, path: string, locales: string[]): boolean {
	if (access.admin) return true;
	const [folder, second = '', name = ''] = path.split('/');
	if (path === TREE_PATH) return locales.some((locale) => can(access, 'view', PAGES, locale));
	if (folder === 'content') {
		const locale = /^[^.]+\.([A-Za-z-]+)(\.draft)?\.yaml$/.exec(name)?.[1];
		return locale !== undefined && can(access, 'view', second, locale);
	}
	if (folder === 'collections') {
		const collection = second.replace(/\.yaml$/, '');
		return locales.some((locale) => can(access, 'view', collection, locale));
	}
	if (path === SCRIPTS_FILE) return canSettings(access, 'scripts');
	if (
		folder === 'assets' ||
		folder === 'blueprints' ||
		folder === 'globals' ||
		folder === 'navigation' ||
		folder === 'seo' ||
		folder === 'settings' ||
		folder === 'taxonomies' ||
		folder === 'templates'
	)
		return canSection(access, folder, 'view');
	if (folder === 'sections' || folder === 'styles') return canSection(access, 'templates', 'view');
	// The addresses of recipients are in the file too, and only Manage shows them.
	if (folder === 'forms') return canSection(access, 'forms', 'manage');
	if (folder === 'fieldsets') return canSection(access, 'blueprints', 'view');
	return folder === 'roles' && canTeam(access, 'roles', 'view');
}

/** Answers `/admin/api/git…`. The session is already checked, the rights are not. */
export async function handleGitApi({
	project: { root, config },
	git: settings,
	access,
	auth: people,
	userId,
	request,
	path,
	query,
}: Pick<ApiContext, 'project' | 'git' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
	auth: Pick<People, 'account'>;
}): Promise<Response> {
	if (!canSection(access, 'git', 'view')) return notFound();
	const mayCommit = canSection(access, 'git', 'manage');
	const locales = config.sites.map(({ locale }) => locale);
	const action = `${request.method} ${path}`;

	const visible = (files: FileChange[]) =>
		files.filter((file) => maySeeFile(access, file.path, locales));
	async function describe(
		repository: Repository | { problem: GitProblem },
		files?: FileChange[],
	): Promise<GitView> {
		if ('problem' in repository) return repository;
		const { head, ahead, behind } = repository;
		const commits = await readCommits(repository);
		return {
			problem: undefined,
			branch: repository.settings.branch,
			head,
			ahead,
			behind,
			files: files ?? visible(await readChanges(repository)),
			commits: commits.map(({ author, user, ...commit }) => ({
				...commit,
				by: user ? (people.account(user)?.name ?? 'Former user') : author,
			})),
			mayCommit,
		};
	}
	const open = () => openRepository(root, settings);
	const view = async () => describe(await open());
	const unable = async () =>
		apiError(409, 'git-not-ready', 'Git cannot be used right now', { current: await view() });
	const moved = async () =>
		apiError(409, 'branch-changed', 'There is a new commit. Look at the list and try again.', {
			current: await view(),
		});
	const isBehind = async () =>
		apiError(409, 'behind', 'The remote branch has newer commits. Nothing was committed or sent.', {
			current: await view(),
		});
	/** Sends everything up to `head` and says what came of it. */
	async function push(repository: Repository, head: string): Promise<Response> {
		let result: PushResult = (await pushBranch(repository, head)) ? 'sent' : 'failed';
		if (result === 'failed' && (await fetchBranch(repository))) {
			const now = await open();
			if (!('problem' in now) && now.behind > 0) result = 'behind';
		}
		return json({ result, view: await view() } satisfies GitPush);
	}

	if (action === 'GET git') return json(await view());
	if (action === 'GET git/ahead') {
		const repository = await open();
		return json({ ahead: 'problem' in repository ? undefined : repository.ahead });
	}
	if (action === 'GET git/file') {
		const file = query.get('path') ?? '';
		if (!maySeeFile(access, file, locales)) return notFound();
		const repository = await open();
		if ('problem' in repository) return notFound();
		const diff = await readDiff(repository, file);
		return diff ? json(diff satisfies GitFile) : notFound();
	}
	if (action === 'POST git/refresh') {
		return inGitQueue(async () => {
			const repository = await open();
			const reached = !('problem' in repository) && (await fetchBranch(repository));
			return json({ reached, view: await view() } satisfies GitRefresh);
		});
	}
	if (action === 'POST git/push') {
		if (!mayCommit) return forbidden();
		const body = await readBody(request, pushSchema);
		if (body.response) return body.response;
		return inGitQueue(async () => {
			const repository = await open();
			if ('problem' in repository) return unable();
			if (repository.head !== body.data.head) return moved();
			return push(repository, repository.head);
		});
	}
	if (action === 'POST git/commit') {
		if (!mayCommit) return forbidden();
		const body = await readBody(request, commitSchema);
		if (body.response) return body.response;
		const { head, title, description, skipCi } = body.data;
		const chosen = new Map(body.data.files.map((file) => [file.path, file]));
		return inGitQueue(async () => {
			let repository = await open();
			if ('problem' in repository) return unable();
			// Without an answer the commit is still made: it waits here for the next push.
			await fetchBranch(repository);
			repository = await open();
			if ('problem' in repository) return unable();
			if (repository.behind > 0) return isBehind();
			if (repository.head !== head) return moved();
			/** Says which of the chosen files are not what the person saw. */
			const outdated = async (files: FileChange[]) => {
				const now = new Map(files.map(({ path, seen }) => [path, seen]));
				const changed = [...chosen.values()].filter(({ path, seen }) => now.get(path) !== seen);
				// The branch moved in the last moment.
				if (changed.length === 0) return moved();
				return apiError(409, 'files-changed', 'Some files changed after you opened this page', {
					paths: changed.map(({ path }) => path),
					current: await describe(await open(), files),
				});
			};
			const files = visible(await readChanges(repository));
			const known = new Map(files.map(({ path, seen }) => [path, seen]));
			if ([...chosen.values()].some(({ path, seen }) => known.get(path) !== seen)) {
				return outdated(files);
			}
			const commit = await commitFiles(repository, [...chosen.values()], {
				title: skipCi ? `[skip ci] ${title}` : title,
				description,
				userId,
				email: `cms@${new URL(request.url).hostname}`,
			});
			if (!commit) return outdated(visible(await readChanges(repository)));
			return push(repository, commit);
		});
	}
	return notFound();
}
