import { InvalidFileError } from '../storage/files.ts';
import type { SnagaConfig } from '../../index.ts';
import { openDisks } from '../assets/disks.ts';
import type { Project } from '../content/entry-types.ts';
import { refreshSites } from '../settings/site-changes.ts';
import { openTheme } from '../styles/shared-styles.ts';
import { openComponents } from '../visual/components.ts';
import { CliError, type Answer, type Problem } from './cli-types.ts';
import { examine } from './doctor.ts';
import { describeSchema } from './schema.ts';
import { answerImport } from './import.ts';
import { answerPage } from './page.ts';
import { answerShot } from './shot.ts';
import { checkSite } from './site-check.ts';
import {
	describeComponents,
	describeFields,
	describeSite,
	listRoutes,
	type SiteFacts,
} from './site-facts.ts';

const CONFIG = 'snaga.config.ts';
type LoadConfig = () => Promise<{ default?: SnagaConfig }>;

/** Everything that a server does with the config when it starts, without its database. */
async function openProject(root: string, load: LoadConfig): Promise<Project> {
	const { default: config } = await load();
	if (!config?.sites) throw new Error('It must have `export default defineConfig({ … })`');
	openComponents(root, config);
	openTheme(root, config);
	openDisks(root, config);
	const project = { root, config };
	await refreshSites(project);
	return project;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const plural = (count: number, thing: string) => `${count} ${thing}${count === 1 ? '' : 's'}`;

function answerProblems(problems: Problem[]): Answer {
	const errors = problems.filter(({ severity }) => severity === 'error').length;
	const warnings = problems.length - errors;
	const lines = problems.map(
		({ severity, file, path, message }) =>
			`${severity === 'error' ? '✗' : '!'} ${file}${path ? ` › ${path}` : ''}\n  ${message.replaceAll('\n', '\n  ')}`,
	);
	const total = `${plural(errors, 'error')}, ${plural(warnings, 'warning')}`;
	return {
		data: { ok: errors === 0, errors, warnings, problems },
		text: [...lines, problems.length === 0 ? '✓ No problems' : total].join('\n'),
		failed: errors > 0,
	};
}

function showSite(facts: SiteFacts): string {
	const names = (all: { handle: string }[]) => all.map(({ handle }) => handle).join(', ') || '—';
	return [
		`${facts.name}, CMS ${facts.cms}`,
		`Languages: ${facts.sites.map(({ locale, prefix }) => `${locale} at ${prefix || '/'}`).join(', ')}`,
		'Collections:',
		...facts.collections.map(
			({ handle, route, template, entries, live, drafts }) =>
				`  ${handle}: ${entries} entries, ${live} live files, ${plural(drafts, 'draft')}${route ? `, ${route}` : ''}${template ? `, template ${template}` : ''}`,
		),
		`Taxonomies: ${names(facts.taxonomies)}`,
		`Global sets: ${names(facts.globals)}`,
		`Menus: ${names(facts.menus)}`,
		`Templates: ${names(facts.templates)}`,
		`Shared sections: ${names(facts.sections)}`,
		`Forms: ${names(facts.forms)}`,
		`Asset containers: ${names(facts.assets)}`,
		`Own components: ${facts.components.own.join(', ') || '—'}`,
		`Built-in components: ${facts.components.builtIn.join(', ')}`,
		`Variables: ${names(facts.variables)}`,
	].join('\n');
}

type Shown = {
	handle: string;
	type: string;
	required?: boolean;
	settings?: object;
	fields?: Shown[];
};
const showFields = (fields: Shown[], depth = 1): string[] =>
	fields.flatMap(({ handle, type, required, settings, fields = [] }) => [
		`${'  '.repeat(depth)}${handle}: ${type}${required ? ', required' : ''}${settings ? ` ${JSON.stringify(settings)}` : ''}`,
		...showFields(fields, depth + 1),
	]);

export const usage = `pnpm cms <command> [name] [--json]

  validate            Check every file of the site as the CMS does before it publishes
  inspect             What the site is made of
  routes              Public addresses and the files behind them
  components [name]   Components of the visual editor, their fields and slots
  fields [owner]      Fields of a blueprint: blog, globals/contacts, fieldsets/address
  schema [kind]       JSON Schema of a kind of file or of a field type
  doctor              Versions, files that connect the CMS, environment
  shot <address>      Pictures of a page of the running site, to look at
  page                Elements of a page in a short form: kit, outline, show, put, remove, new
  import              Entries of another site into drafts: template, check, run

They only read files, except \`page put\`, \`page remove\`, \`page new\` and \`import\`. \`validate\` and \`doctor\` end
with code 1 when there is an error.`;

const commands: Record<string, (root: string, load: LoadConfig, name?: string) => Promise<Answer>> =
	{
		async validate(root, load) {
			let project: Project;
			try {
				project = await openProject(root, load);
			} catch (error) {
				return answerProblems([{ severity: 'error', file: CONFIG, message: messageOf(error) }]);
			}
			return answerProblems(await checkSite(project));
		},
		async inspect(root, load) {
			const data = await describeSite(await openProject(root, load));
			return { data, text: showSite(data) };
		},
		async routes(root, load) {
			const data = await listRoutes(await openProject(root, load));
			return { data, text: data.map(({ address, file }) => `${address}  ${file}`).join('\n') };
		},
		async components(root, load, name) {
			const data = describeComponents(await openProject(root, load), name);
			const text = [data]
				.flat()
				.flatMap(({ handle, group, fields, slots }) => [
					`${handle} (${group})${Object.keys(slots).length > 0 ? `, slots: ${Object.keys(slots).join(', ')}` : ''}`,
					...(name ? showFields(fields) : []),
				])
				.join('\n');
			return { data, text };
		},
		async fields(root, load, name) {
			const data = await describeFields(await openProject(root, load), name);
			if (Array.isArray(data)) return { data, text: data.join('\n') };
			return { data, text: [data.owner, ...showFields(data.fields)].join('\n') };
		},
		async schema(_root, _load, name) {
			const data = describeSchema(name);
			if (!('files' in data)) return { data, text: JSON.stringify(data, null, 2) };
			const { files = [], fields = [] } = data;
			return {
				data,
				text: [
					...files.map(({ kind, file }) => `${kind}  ${file}`),
					`Field types: ${fields.join(', ')}`,
				].join('\n'),
			};
		},
		async doctor(root, load) {
			let config: SnagaConfig | undefined;
			let problem: string | undefined;
			try {
				({ config } = await openProject(root, load));
			} catch (error) {
				problem = messageOf(error);
			}
			const findings = await examine(root, config);
			findings.unshift({
				status: problem === undefined ? 'ok' : 'error',
				about: CONFIG,
				message: problem ?? 'It can be read',
			});
			const failed = findings.some(({ status }) => status === 'error');
			const marks = { ok: '✓', warning: '!', error: '✗' };
			return {
				data: { ok: !failed, findings },
				text: findings
					.map(({ status, about, message }) => `${marks[status]} ${about}: ${message}`)
					.join('\n'),
				failed,
			};
		},
	};

/** `names` of the command: `['fields', 'blog']`. */
export async function answer(
	names: readonly string[],
	root: string,
	load: LoadConfig,
): Promise<Answer> {
	const [command = '', name, ...rest] = names;
	const more = names.slice(1);
	const run = Object.hasOwn(commands, command) ? commands[command] : undefined;
	const takesName = ['components', 'fields', 'schema'].includes(command);
	const isLong = ['page', 'shot', 'import'].includes(command);
	if (!isLong && (!run || rest.length > 0 || (name !== undefined && !takesName))) {
		return { data: { error: 'No such command', usage }, text: usage, failed: true };
	}
	try {
		if (command === 'shot') return await answerShot(more);
		if (command === 'page') return await answerPage(await openProject(root, load), more);
		if (command === 'import') return await answerImport(await openProject(root, load), more);
		return await run!(root, load, name);
	} catch (error) {
		const message = messageOf(error).replaceAll(`${root}/`, '');
		const isExpected = error instanceof CliError;
		const hint =
			error instanceof InvalidFileError ? '\nRun `pnpm cms validate` to see every problem.' : '';
		if (!isExpected && !hint) console.error(error);
		return { data: { error: message }, text: `✗ ${message}${hint}`, failed: true };
	}
}
