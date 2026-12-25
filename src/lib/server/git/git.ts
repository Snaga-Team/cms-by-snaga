import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorLog } from '../log.ts';
import type { CommitInfo, DiffLine, FileChange, FileDiff, GitProblem } from './git-types.ts';

const logError = errorLog('Git');

export interface GitSettings {
	/** The only branch that the CMS commits to and pushes. */
	branch: string;
	/** For a remote with an https address. Otherwise git uses what the system has. */
	token: string | undefined;
	username: string;
}

/** Undefined: Git is not set up, and nothing is ever committed. */
export function readGitSettings(env: NodeJS.ProcessEnv): GitSettings | undefined {
	const branch = env.GIT_BRANCH?.trim();
	if (!branch) return undefined;
	return {
		branch,
		token: env.GIT_TOKEN?.trim() || undefined,
		username: env.GIT_USERNAME?.trim() || 'x-access-token',
	};
}

/** Folders of the site that hold content. Code and `data/` are not among them. */
const FOLDERS = [
	'assets',
	'blueprints',
	'collections',
	'content',
	'fieldsets',
	'forms',
	'globals',
	'navigation',
	'roles',
	'sections',
	'seo',
	'settings',
	'styles',
	'taxonomies',
	'templates',
];

/**
 * True for a file that may get into a commit. Names with a dot are temporary files, deleted
 * entries, `.env` and the like.
 */
export function isContentPath(path: string): boolean {
	const [folder, ...rest] = path.split('/');
	return (
		FOLDERS.includes(folder!) &&
		rest.length > 0 &&
		rest.every((name, index) =>
			name.startsWith('.') ? name === '.gitkeep' && index === rest.length - 1 : name !== '',
		)
	);
}

class GitError extends Error {
	readonly code: number | string | null;
	readonly stderr: string;

	constructor(command: string, code: number | string | null, stderr: string) {
		// An address may hold a password.
		super(`git ${command} failed (${code}): ${stderr.replace(/:\/\/[^/@\s]+@/g, '://')}`);
		this.code = code;
		this.stderr = stderr;
	}
}

/** Only the message: in the rest an address may still have its password. */
const logGit = (error: unknown) => logError(error instanceof GitError ? error.message : error);

/**
 * What git, ssh and the https helper need from the system. The rest stays here: it holds
 * `SNAGA_SECRET` and the passwords of email and disks.
 */
const NEEDED =
	/^(GIT_.+|PATH|HOME|USER|LOGNAME|LANG|LC_.+|TZ|TMPDIR|TEMP|TMP|XDG_CONFIG_HOME|SSH_AUTH_SOCK|SSH_AGENT_PID|SSL_CERT_(FILE|DIR)|CURL_CA_BUNDLE|(HTTPS?|ALL|NO)_PROXY|SYSTEMROOT|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PATHEXT|COMSPEC)$/i;
/** They would point git to another repository, for example when it is git that started us. */
const FOREIGN =
	/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX|TOKEN|USERNAME)$/;

interface RunOptions {
	input?: string;
	env?: Record<string, string>;
	timeout?: number;
}

async function run(root: string, args: string[], options: RunOptions = {}): Promise<string> {
	const { input, env, timeout = 60_000 } = options;
	const inherited = Object.entries(process.env).filter(
		([name]) => NEEDED.test(name) && !FOREIGN.test(name),
	);
	const child = spawn(
		'git',
		[
			'--literal-pathspecs',
			// Hooks belong to the developer's machine: their tools may be missing here.
			...['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'],
			...['-c', 'gc.auto=0', '-c', 'maintenance.auto=false'],
			...args,
		],
		{
			cwd: root,
			// Without a terminal nothing can stop and wait for a password.
			detached: true,
			env: {
				...Object.fromEntries(inherited),
				LC_ALL: 'C',
				GIT_TERMINAL_PROMPT: '0',
				GIT_ASKPASS: '',
				SSH_ASKPASS_REQUIRE: 'never',
				...env,
			},
		},
	);
	const { promise, resolve, reject } = Promise.withResolvers<string>();
	const command = args.find((arg, index) => !arg.startsWith('-') && args[index - 1] !== '-c') ?? '';
	const out: Buffer[] = [];
	const err: Buffer[] = [];
	let late = false;
	const timer = setTimeout(() => {
		late = true;
		// The group: ssh and the https helper are processes of their own.
		if (child.pid) process.kill(-child.pid, 'SIGKILL');
	}, timeout);
	child.stdout.on('data', (chunk) => out.push(chunk));
	child.stderr.on('data', (chunk) => err.push(chunk));
	child.on('error', (error: NodeJS.ErrnoException) =>
		reject(new GitError(command, error.code ?? 'spawn', error.message)),
	);
	child.on('close', (code) => {
		if (code === 0) resolve(Buffer.concat(out).toString('utf8'));
		else {
			const reason = late ? 'timed out' : Buffer.concat(err).toString('utf8');
			reject(new GitError(command, code, reason));
		}
	});
	// Git may leave without reading everything.
	child.stdin.on('error', () => undefined);
	child.stdin.end(input);
	try {
		return await promise;
	} finally {
		clearTimeout(timer);
	}
}

/** For questions that git answers with a failure. */
const ask = async (root: string, args: string[]) => {
	try {
		return (await run(root, args)).trim() || undefined;
	} catch (error) {
		if (error instanceof GitError && error.code !== 'ENOENT') return undefined;
		throw error;
	}
};

let last: Promise<unknown> = Promise.resolve();
/** Commits and pushes go one at a time. */
export function inGitQueue<T>(change: () => Promise<T>): Promise<T> {
	const result = last.then(change);
	last = result.catch(() => undefined);
	return result;
}

export interface Repository {
	root: string;
	settings: GitSettings;
	head: string;
	/** Path of the site inside the repository: empty or with a slash at the end. */
	prefix: string;
	index: string;
	objects: string;
	/** Commits that the remote does not have, as far as the last contact tells. */
	ahead: number;
	behind: number;
	/** Arguments for `rev-list` that leave only commits to be sent. */
	unsent: string[];
}

const trackingRef = ({ branch }: GitSettings) => `refs/remotes/origin/${branch}`;

/** Reads the state from the disk only: the remote is asked by `fetchBranch`. */
export async function openRepository(
	root: string,
	settings: GitSettings | undefined,
): Promise<Repository | { problem: GitProblem }> {
	if (!settings) return { problem: 'not-set' };
	let paths: string[];
	try {
		const args = ['--show-prefix', '--git-dir', '--git-path', 'index', '--git-path', 'objects'];
		paths = (await run(root, ['rev-parse', '--path-format=absolute', ...args])).split('\n');
	} catch (error) {
		if (!(error instanceof GitError)) throw error;
		if (error.code === 'ENOENT') return { problem: 'no-git' };
		logGit(error);
		return { problem: 'no-repository' };
	}
	const [prefix, directory, index, objects] = paths as [string, string, string, string];
	if ((await ask(root, ['symbolic-ref', '-q', 'HEAD'])) !== `refs/heads/${settings.branch}`) {
		return { problem: 'other-branch' };
	}
	const head = await ask(root, ['rev-parse', '-q', '--verify', 'HEAD^{commit}']);
	if (!head) return { problem: 'no-commits' };
	if (!(await ask(root, ['remote', 'get-url', 'origin']))) return { problem: 'no-remote' };
	const unfinished = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'index.lock'];
	if (unfinished.some((name) => existsSync(join(directory, name)))) return { problem: 'busy' };

	const tracking = trackingRef(settings);
	const known = await ask(root, ['rev-parse', '-q', '--verify', tracking]);
	const unsent = [head, '--not', known ?? '--remotes=origin'];
	const count = async (range: string[]) =>
		Number(await run(root, ['rev-list', '--count', ...range]));
	return {
		root,
		settings,
		head,
		prefix,
		index,
		objects,
		ahead: await count(unsent),
		behind: known ? await count([known, '--not', head]) : 0,
		unsent,
	};
}

type Git = (args: string[], input?: string) => Promise<string>;

/** An index of its own: the one of the repository may hold what a developer has prepared. */
async function withIndex<T>(
	repository: Repository,
	keep: boolean,
	use: (git: Git, index: string) => Promise<T>,
) {
	const { root, objects } = repository;
	const folder = await mkdtemp(join(tmpdir(), 'snaga-git-'));
	try {
		const index = join(folder, 'index');
		const env: Record<string, string> = { GIT_INDEX_FILE: index };
		if (!keep) {
			// Looking leaves nothing in the repository.
			env.GIT_OBJECT_DIRECTORY = join(folder, 'objects');
			env.GIT_ALTERNATE_OBJECT_DIRECTORIES = JSON.stringify(objects);
			await mkdir(env.GIT_OBJECT_DIRECTORY);
		}
		const speed = keep ? [] : ['-c', 'core.compression=0'];
		return await use((args, input) => run(root, [...speed, ...args], { env, input }), index);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}

const isFile = (mode: string) => mode === '100644' || mode === '100755' || mode === '000000';
const list = (paths: string[]) => paths.map((path) => `${path}\0`).join('');
const takeFiles = (git: Git, paths: string[]) =>
	git(['update-index', '-z', '--add', '--remove', '--replace', '--stdin'], list(paths));

/** What the index changes in the last commit. */
async function readIndex(git: Git, head: string): Promise<FileChange[]> {
	const format = ['--raw', '--numstat', '--no-abbrev', '--no-renames', '--no-ext-diff', '-z'];
	const parts = (
		await git(['diff-index', '--cached', '--relative', ...format, head, '--', ...FOLDERS])
	).split('\0');
	const files = new Map<string, FileChange>();
	for (let index = 0; index < parts.length; index++) {
		const part = parts[index]!;
		if (part.startsWith(':')) {
			const [before, mode, , hash, state] = part.slice(1).split(' ') as [string, ...string[]];
			const path = parts[++index]!;
			if (!isContentPath(path) || !isFile(before) || !isFile(mode!)) continue;
			files.set(path, {
				path,
				state: state === 'A' ? 'added' : state === 'D' ? 'deleted' : 'modified',
				added: undefined,
				removed: undefined,
				seen: `${mode} ${hash}`,
			});
		} else if (part) {
			const [added, removed, ...path] = part.split('\t');
			const file = files.get(path.join('\t'));
			if (!file || added === '-') continue;
			file.added = Number(added);
			file.removed = Number(removed);
		}
	}
	return [...files.values()];
}

/** The index as if all content were added to it. */
async function lookAt<T>(repository: Repository, use: (git: Git) => Promise<T>): Promise<T> {
	return withIndex(repository, false, async (git, copy) => {
		// A copy knows the times of the files, so git reads only the changed ones.
		if (existsSync(repository.index)) {
			// Git compares the contents of files that are not older than the index. With the time of
			// the copy it would miss a change of the same size made in the second of the last commit.
			const { mtimeMs } = await stat(repository.index);
			await copyFile(repository.index, copy);
			const seconds = Math.floor(mtimeMs / 1000);
			await utimes(copy, seconds, seconds);
		} else await git(['read-tree', repository.head]);
		const which = ['--modified', '--deleted', '--others', '--exclude-standard'];
		const found = (await git(['ls-files', '-z', ...which, '--', ...FOLDERS])).split('\0');
		await takeFiles(git, [...new Set(found)].filter(isContentPath));
		return use(git);
	});
}

export const readChanges = (repository: Repository) =>
	lookAt(repository, (git) => readIndex(git, repository.head));

const MAX_DIFF = 2000;
const kinds: Record<string, DiffLine['kind']> = {
	'@': 'place',
	' ': 'same',
	'+': 'added',
	'-': 'removed',
};

/** Undefined when the file has no changes. */
export async function readDiff(
	repository: Repository,
	path: string,
): Promise<(FileChange & FileDiff) | undefined> {
	return lookAt(repository, async (git) => {
		const file = (await readIndex(git, repository.head)).find((change) => change.path === path);
		if (!file) return undefined;
		if (file.added === undefined) return { ...file, lines: undefined, cut: false };
		const format = ['-p', '--no-color', '--no-renames', '--no-ext-diff', '--no-textconv'];
		const text = await git(['diff-index', '--cached', ...format, repository.head, '--', path]);
		const all = text.split('\n');
		const start = all.findIndex((line) => line.startsWith('@@'));
		const lines = (start < 0 ? [] : all.slice(start))
			// The rest are notes, such as "No newline at end of file".
			.filter((line) => line !== '' && Object.hasOwn(kinds, line[0]!))
			.map((line) => ({
				kind: kinds[line[0]!]!,
				text: line.startsWith('@@') ? line : line.slice(1),
			}));
		return { ...file, lines: lines.slice(0, MAX_DIFF), cut: lines.length > MAX_DIFF };
	});
}

const AUTHOR = 'Snaga-User';

/** The latest commits, and in any case the ones to be sent, up to 50. */
export async function readCommits(repository: Repository): Promise<CommitInfo[]> {
	const { root, head, ahead, unsent } = repository;
	const waiting = new Set((await run(root, ['rev-list', ...unsent])).split('\n'));
	const amount = Math.min(50, Math.max(10, ahead));
	const format = '--format=%H%x00%h%x00%an%x00%aI%x00%s%x00%b';
	const parts = (
		await run(root, ['log', '-z', `-n${amount}`, '--no-show-signature', format, head])
	).split('\0');
	const commits: CommitInfo[] = [];
	for (let index = 0; index + 5 < parts.length; index += 6) {
		const [id, short, author, at, title, body] = parts.slice(index, index + 6) as [
			string,
			string,
			string,
			string,
			string,
			string,
		];
		const trailer = new RegExp(`(?:^|\\n)${AUTHOR}: (\\S+)\\s*$`).exec(body);
		const description = (trailer ? body.slice(0, trailer.index) : body).trim();
		commits.push({
			id,
			short,
			title,
			description,
			author,
			user: trailer?.[1],
			at,
			sent: !waiting.has(id),
		});
	}
	return commits;
}

interface Message {
	title: string;
	description: string;
	userId: string;
	/** Address of the CMS itself. */
	email: string;
}

/**
 * Commits exactly the contents that were seen. Undefined, and no commit, when a file or the branch
 * is another one by now.
 */
export async function commitFiles(
	repository: Repository,
	files: Pick<FileChange, 'path' | 'seen'>[],
	{ title, description, userId, email }: Message,
): Promise<string | undefined> {
	const { root, head, prefix, settings } = repository;
	if (files.length === 0 || !files.every(({ path }) => isContentPath(path))) {
		throw new Error('Only content can be committed');
	}
	const commit = await withIndex(repository, true, async (git) => {
		await git(['read-tree', head]);
		await takeFiles(
			git,
			files.map(({ path }) => path),
		);
		// What is in the index now is what gets committed, whatever happens to the files later.
		const taken = new Map((await readIndex(git, head)).map(({ path, seen }) => [path, seen]));
		if (taken.size !== files.length || files.some(({ path, seen }) => taken.get(path) !== seen)) {
			return undefined;
		}
		const tree = (await git(['write-tree'])).trim();
		const text = [title, description, `${AUTHOR}: ${userId}`].filter(Boolean).join('\n\n');
		const identity = {
			GIT_AUTHOR_NAME: 'Snaga CMS',
			GIT_AUTHOR_EMAIL: email,
			GIT_COMMITTER_NAME: 'Snaga CMS',
			GIT_COMMITTER_EMAIL: email,
		};
		const args = ['commit-tree', tree, '-p', head, '-F', '-'];
		return (await run(root, args, { input: `${text}\n`, env: identity })).trim();
	});
	if (!commit) return undefined;
	const branch = `refs/heads/${settings.branch}`;
	try {
		await run(root, ['update-ref', '-m', `commit (cms): ${title}`, branch, commit, head]);
	} catch (error) {
		const now = await ask(root, ['rev-parse', '-q', '--verify', branch]);
		if (now !== head) return undefined;
		throw error;
	}
	// The index of the repository still has the old versions: git there would show them as staged.
	const entries = files.map(({ path, seen }) => {
		const [mode, hash] = seen.split(' ') as [string, string];
		return `${mode === '000000' ? '0' : mode} ${hash}\t${prefix}${path}`;
	});
	await run(root, ['update-index', '-z', '--index-info'], { input: list(entries) }).catch(logGit);
	return commit;
}

/** Gives the token to the host of the remote only, and only over https. */
async function askRemote(
	{ root, settings }: Repository,
	args: string[],
	timeout: number,
): Promise<void> {
	const push = args[0] === 'push' ? ['--push'] : [];
	const address = URL.parse((await ask(root, ['remote', 'get-url', ...push, 'origin'])) ?? '');
	const { token, username } = settings;
	const access = address?.protocol === 'https:' && token !== undefined;
	const key = `credential.${address?.origin}.helper`;
	const helper =
		'!f() { test "$1" = get && echo "username=$SNAGA_GIT_USER" && echo "password=$SNAGA_GIT_TOKEN"; }; f';
	await run(root, [...(access ? ['-c', `${key}=`, '-c', `${key}=${helper}`] : []), ...args], {
		env: access ? { SNAGA_GIT_USER: username, SNAGA_GIT_TOKEN: token } : {},
		timeout,
	});
}

/** Learns what the remote has. False: it did not answer. */
export async function fetchBranch(repository: Repository): Promise<boolean> {
	const { branch } = repository.settings;
	const refs = `+refs/heads/${branch}:${trackingRef(repository.settings)}`;
	const options = ['--no-tags', '--no-recurse-submodules', '--no-write-fetch-head'];
	try {
		await askRemote(repository, ['fetch', ...options, 'origin', refs], 30_000);
		return true;
	} catch (error) {
		if (!(error instanceof GitError)) throw error;
		// The first push makes the branch.
		if (error.stderr.includes("couldn't find remote ref")) return true;
		logGit(error);
		return false;
	}
}

/** Sends all commits up to `head`. Never forces: false when the remote refuses or is silent. */
export async function pushBranch(repository: Repository, head: string): Promise<boolean> {
	const { root, settings } = repository;
	const options = ['--no-follow-tags', '--no-recurse-submodules', '--no-force'];
	try {
		const refs = `${head}:refs/heads/${settings.branch}`;
		await askRemote(repository, ['push', ...options, 'origin', refs], 5 * 60_000);
	} catch (error) {
		if (!(error instanceof GitError)) throw error;
		logGit(error);
		return false;
	}
	// Git does it itself only when the remote is set up in the usual way.
	await run(root, ['update-ref', trackingRef(settings), head]).catch(logGit);
	return true;
}
