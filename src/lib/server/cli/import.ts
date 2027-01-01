import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access as canOpen, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import { readAccess, ADMIN } from '../access/access.ts';
import { createAuth, type Auth } from '../access/auth.ts';
import type { Project } from '../content/entry-types.ts';
import { toCsvFile } from '../csv.ts';
import { createDownload, type Download } from '../import/download.ts';
import { handleImportApi } from '../import/import-api.ts';
import type { ImportTemplate, ImportView } from '../import/import-types.ts';
import type {
	WpChoice,
	WpChoiceView,
	WpImportView,
	WpTarget,
} from '../import/wordpress/wordpress-types.ts';
import { CliError, type Answer } from './cli-types.ts';

export const importUsage = `pnpm cms import <command>

  template <collection> [file.csv]     Columns of a table for the collection. With a file: writes it
  check <table.csv> --to <collection>  Checks a table. Writes nothing to the content
  check <export.xml>...                Checks an export of WordPress. Also: the id of one that is uploaded
  run <id>                             Writes drafts. The id comes from check. Again: goes on

  --locale <language>   The original language without it
  --choice <file.yaml>  For WordPress: what goes where. When the file is not there, it is written with a proposal
  --as <email>          The account that imports. The first administrator without it

A person publishes the drafts in the admin, under Import. It can be undone there too.`;

const wrong = () => new CliError(importUsage);
const isId = (text: string) => /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(text);

interface Options {
	to?: string | undefined;
	locale: string;
	choice?: string | undefined;
}
type Send = (method: string, path: string, body?: BodyInit) => Promise<Response>;
interface Desk {
	root: string;
	auth: Auth;
	/** Asks the same code that answers the admin, so rights, checks and results are the same. */
	send: Send;
	get: <T>(path: string) => Promise<T>;
}

async function answerOf<T>(response: Response): Promise<T> {
	if (response.status === 204) return undefined as T;
	const body = (await response.json()) as T & { message?: string };
	if (!response.ok) throw new CliError(body.message ?? `The CMS refused it (${response.status})`);
	return body;
}

async function openDesk(
	project: Project,
	email: string | undefined,
	download: Download,
): Promise<Desk> {
	const { root } = project;
	const file = join(root, 'data/snaga.db');
	const noAccounts =
		'The site has no accounts yet. Start it, open /admin and create the administrator: the import needs its author.';
	await canOpen(file).catch(() => {
		throw new CliError(noAccounts);
	});
	// Nobody signs in here, so the secret of the site is not needed.
	const auth = await createAuth(file, randomUUID() + randomUUID(), 'http://localhost');
	try {
		if (auth.needsSetup()) throw new CliError(noAccounts);
		const people = auth.users().filter(({ disabled }) => !disabled);
		const person = people.find((one) =>
			email ? one.email.toLowerCase() === email.toLowerCase() : one.roles.includes(ADMIN),
		);
		if (!person) throw new CliError('There is no such open account');
		const access = await readAccess(root, person);
		const send: Send = (method, path, body) => {
			const url = new URL(`http://localhost/${path}`);
			return handleImportApi(
				{
					project,
					access,
					userId: person.id,
					auth,
					mailer: undefined,
					request: new Request(url, {
						method,
						...(body !== undefined && { body, duplex: 'half' }),
					} as RequestInit),
					path: url.pathname.slice(1),
					query: url.searchParams,
				},
				download,
			);
		};
		return { root, auth, send, get: async (path) => answerOf(await send('GET', path)) };
	} catch (error) {
		auth.close();
		throw error;
	}
}

const q = encodeURIComponent;
const plural = (count: number, one: string, many = `${one}s`) =>
	`${count} ${count === 1 ? one : many}`;

async function template({ root, get }: Desk, [collection, file, ...rest]: string[], at: Options) {
	if (!collection || rest.length > 0) throw wrong();
	const query = `collection=${q(collection)}&locale=${q(at.locale)}`;
	const { columns, leftOut } = await get<ImportTemplate>(`import/csv?${query}`).catch(
		(error: unknown) => {
			throw error instanceof CliError
				? new CliError(`No table can go to ${collection} in ${at.locale}: ${error.message}`)
				: error;
		},
	);
	if (file) {
		const rows = [columns.map(({ name }) => name), columns.map(({ example }) => example)];
		await writeNew(resolve(root, file), toCsvFile(rows));
	}
	const text = [
		...columns.map(
			({ name, required, format, values, more }) =>
				`${name}${required ? '*' : ''}: ${format}${values.length > 0 ? ` (${values.join(', ')}${more > 0 ? `, ${more} more` : ''})` : ''}`,
		),
		...leftOut.map(
			({ label, required, reason }) =>
				`No column: ${label}${required ? ', required' : ''}. ${reason}`,
		),
		...(file ? [`Written: ${file}`] : []),
	];
	return { data: { columns, leftOut, file }, text: text.join('\n') };
}

async function writeNew(path: string, text: string | Uint8Array) {
	await writeFile(path, text, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
		if (error.code === 'EEXIST') throw new CliError(`${path} is there already`);
		if (error.code === 'ENOENT') throw new CliError(`There is no folder for ${path}`);
		throw error;
	});
}

async function check(desk: Desk, files: string[], at: Options): Promise<Answer> {
	const [first] = files;
	if (!first) throw wrong();
	const isExport = isId(first) || files.every((file) => /\.xml$/i.test(file));
	if (isExport ? at.to !== undefined : files.length > 1 || at.choice) throw wrong();
	if (!isExport && !at.to)
		throw new CliError('Name the collection of the table: --to <collection>');
	if (!isId(first)) {
		for (const file of files) {
			const found = await stat(resolve(desk.root, file)).catch(() => undefined);
			if (!found?.isFile()) throw new CliError(`There is no file ${file}`);
		}
	}
	return isExport ? checkExport(desk, files, at) : checkTable(desk, first, at);
}

async function checkTable(desk: Desk, file: string, { to, locale }: Options) {
	const query = `collection=${q(to!)}&locale=${q(locale)}&name=${q(basename(file))}`;
	const body = await readFile(resolve(desk.root, file));
	const { id } = await answerOf<{ id: string }>(
		await desk.send('POST', `import/csv?${query}`, body),
	);
	const { counts, titles, problems, totalProblems } = await desk.get<ImportView>(`import/${id}`);
	const text = [
		countsLine(counts),
		`First titles: ${titles.join(' | ')}`,
		...problems.map(
			({ row, column, level, message, fix }) =>
				`${level} row ${row}${column ? ` ${column}` : ''}: ${message}${fix ? `. ${fix}` : ''}`,
		),
		...(totalProblems > problems.length
			? [`And ${totalProblems - problems.length} more, see the admin`]
			: []),
		nextLine(id, counts.ready),
	];
	return {
		data: { id, counts, titles, problems, totalProblems },
		text: text.join('\n'),
		failed: counts.ready === 0,
	};
}

const countsLine = ({ ready, errors, skipped, warnings }: ImportView['counts']) =>
	`${ready} ready (${warnings} with warnings), ${errors} with errors, ${skipped} are here already`;
const nextLine = (id: string, ready: number) =>
	ready > 0 ? `To write the drafts: pnpm cms import run ${id}` : 'There is nothing to import';

async function uploadExport(desk: Desk, files: string[], locale: string): Promise<string> {
	let id: string | undefined;
	for (const file of files) {
		const body = Readable.toWeb(createReadStream(resolve(desk.root, file))) as BodyInit;
		const query = `locale=${q(locale)}&name=${q(basename(file))}`;
		const path = id ? `import/wordpress/${id}/files` : 'import/wordpress';
		({ id } = await answerOf<{ id: string }>(await desk.send('POST', `${path}?${query}`, body)));
	}
	return id!;
}

/**
 * An export has drafts, private entries and addresses of people. The answer goes to an agent, so
 * it has only numbers and names of types, fields and blocks. The admin shows the entries.
 */
async function checkExport(desk: Desk, files: string[], { locale, choice: path }: Options) {
	const { auth, get, send, root } = desk;
	const known = files.length === 1 && isId(files[0]!) ? files[0] : undefined;
	if (!known && files.some(isId)) throw wrong();
	const id = known ?? (await uploadExport(desk, files, locale));
	const at = `import/wordpress/${id}`;
	if ((await get<WpImportView>(at)).state === 'uploading') {
		await answerOf(await send('POST', `${at}/read`));
		await auth.wpImports.active?.finished;
	}
	const { review, refusal } = await get<WpImportView>(at);
	if (!review) throw new CliError(refusal ?? 'These files are not read yet');
	const { types, targets, taxonomies, choice: proposed } = await get<WpChoiceView>(`${at}/choice`);

	const isThere =
		path !== undefined &&
		(await canOpen(resolve(root, path)).then(
			() => true,
			() => false,
		));
	let choice: WpChoice = proposed;
	if (isThere) choice = await readChoice(resolve(root, path));
	else if (path) await writeNew(resolve(root, path), stringify(proposed, { lineWidth: 0 }));
	await answerOf(await send('POST', `${at}/check`, JSON.stringify(choice)));
	await auth.wpImports.active?.finished;
	const result = auth.wpImports.checkOf(id);

	const view =
		result?.state === 'done' ? await get<ImportView>(`import/${result.import}`) : undefined;
	const refused = result?.state === 'refused' ? result.message : undefined;
	const issues = (view?.issues ?? []).map(({ column, level, message, fix, entries }) => ({
		column,
		level,
		message,
		fix,
		entries,
	}));
	// What nobody gave a place, so that it is not lost in silence.
	const unused = types.flatMap(({ name, sources }) => {
		const move = choice?.types?.[name];
		if (!move) return [name];
		const taken = { ...move.fields, ...move.create?.fields };
		return sources.filter((one) => !taken[one.id]).map((one) => `${name} ${one.id}`);
	});
	// Of the whole export: the choice can leave some of them behind.
	const held = { draft: 0, closed: 0 };
	for (const { status, result } of auth.wpImports.review(id)?.entries ?? []) {
		if (result !== 'left' && (status === 'draft' || status === 'closed')) held[status]++;
	}
	const shown = {
		unused,
		held,
		builders: review.builders,
		reasons: review.reasons.map(({ message, fix, result, entries, types }) => ({
			message,
			fix,
			result,
			entries,
			types,
		})),
		leftOut: review.leftOut,
		warnings: review.warnings,
	};
	const text = [
		`Export ${id}, old site ${review.site.address}`,
		'Types of the old site, with what each has:',
		...types.map(
			({ name, title, sources }) =>
				`  ${name} (${title}): ${sources.map((one) => one.id).join(', ')}`,
		),
		'Collections here, with their fields:',
		...targets.map(showTarget),
		...shown.reasons.map(
			({ message, fix, result, entries }) =>
				`${result === 'left' ? 'stays behind' : 'note'}: ${message}, ${plural(entries, 'entry', 'entries')}. ${fix}`,
		),
		...shown.leftOut.map(({ title, count, reason }) => `not moved: ${title}, ${count}. ${reason}`),
		...shown.warnings.map(({ title, text }) => `warning: ${title}. ${text}`),
		'Choice:',
		stringify(choice, { lineWidth: 0 }).trimEnd().replace(/^/gm, '  '),
		...(unused.length > 0 ? [`Has no place in the choice: ${unused.join(', ')}`] : []),
		...(held.draft + held.closed > 0
			? [
					`Not open on the old site: ${plural(held.draft, 'draft')}, ${held.closed} private. They come as drafts and are never published with the others`,
				]
			: []),
		...(path && !isThere ? [`The choice is written to ${path}`] : []),
		...(refused ? [`✗ ${refused}`] : []),
		...(view
			? [
					countsLine(view.counts),
					...view.plan.map(
						({ place, amount, thing, isNew }) =>
							`  ${place}${isNew ? ' (new)' : ''}: ${amount} × ${thing}`,
					),
					...issues.map(
						({ column, level, message, fix, entries }) =>
							`${level}${column ? ` ${column}` : ''}: ${message}, ${plural(entries, 'entry', 'entries')}${fix ? `. ${fix}` : ''}`,
					),
				]
			: []),
		`To check another choice: pnpm cms import check ${id} --choice <file.yaml>`,
		...(view ? [nextLine(view.id, view.counts.ready)] : []),
	];
	return {
		data: {
			export: id,
			id: view?.id,
			site: review.site.address,
			types,
			targets,
			taxonomies,
			...shown,
			choice,
			refused,
			counts: view?.counts,
			plan: view?.plan,
			issues,
		},
		text: text.join('\n'),
		failed: !view || view.counts.ready === 0,
	};
}

const showTarget = ({ handle, title, fields }: WpTarget) =>
	`  ${handle} (${title}): ${fields.map((one) => `${one.handle} ${one.type}${one.required ? '*' : ''}`).join(', ')}`;

async function readChoice(path: string): Promise<WpChoice> {
	try {
		return parse(await readFile(path, 'utf8')) as WpChoice;
	} catch (error) {
		throw new CliError(`The choice is not YAML: ${(error as Error).message}`);
	}
}

async function run(desk: Desk, [id, ...rest]: string[]): Promise<Answer> {
	const { auth, get, send } = desk;
	if (!id || rest.length > 0 || !isId(id)) throw wrong();
	// As the button Stop: the entry that is being written is finished, and `run` can go on later.
	const stop = () => auth.imports.active?.stop.abort();
	process.once('SIGINT', stop).once('SIGTERM', stop);
	try {
		await answerOf(await send('POST', `import/${id}/start`));
		await auth.imports.active?.finished;
	} finally {
		process.off('SIGINT', stop).off('SIGTERM', stop);
	}
	const { run, failures, totalFailures, source } = await get<ImportView>(`import/${id}`);
	const isDone = run?.state === 'done';
	const failed = failures.map(({ row, column, message, url }) =>
		// Rows and addresses of an export can belong to entries that were private.
		source === 'csv' ? { row, column, message, url } : { column, message },
	);
	const text = [
		isDone
			? '✓ The drafts are written'
			: `✗ Stopped. ${run?.reason ?? ''} To go on: pnpm cms import run ${id}`,
		...(run?.steps ?? []).map(
			({ name, done, failed, total }) =>
				`  ${name}: ${done} of ${total}${failed > 0 ? `, ${failed} failed` : ''}`,
		),
		...failed.map(
			(one) =>
				`failed${'row' in one ? ` row ${one.row}` : ''} ${one.column}: ${one.message}${'url' in one && one.url ? ` ${one.url}` : ''}`,
		),
		...(totalFailures > failures.length ? [`And ${totalFailures - failures.length} more`] : []),
		`Report, publishing and undo: /admin/import/${id}`,
	];
	return {
		data: {
			id,
			state: run?.state,
			reason: run?.reason,
			steps: run?.steps,
			failures: failed,
			totalFailures,
		},
		text: text.join('\n'),
		failed: !isDone,
	};
}

/** `names` after `import`. */
export async function answerImport(
	project: Project,
	names: readonly string[],
	download: Download = createDownload(),
): Promise<Answer> {
	let parsed;
	try {
		parsed = parseArgs({
			args: [...names],
			allowPositionals: true,
			options: {
				to: { type: 'string' },
				locale: { type: 'string' },
				choice: { type: 'string' },
				as: { type: 'string' },
			},
		});
	} catch {
		throw wrong();
	}
	const { values, positionals } = parsed;
	const [command, ...rest] = positionals;
	if (command !== 'template' && command !== 'check' && command !== 'run') throw wrong();
	const locales = project.config.sites.map(({ locale }) => locale);
	const { to, choice, locale = locales[0]! } = values;
	if (!locales.includes(locale)) {
		throw new CliError(`The site has no language ${locale}. It has ${locales.join(', ')}`);
	}
	const desk = await openDesk(project, values.as, download);
	try {
		if (command === 'template') return await template(desk, rest, { locale });
		if (command === 'check') return await check(desk, rest, { to, choice, locale });
		return await run(desk, rest);
	} finally {
		desk.auth.close();
	}
}
