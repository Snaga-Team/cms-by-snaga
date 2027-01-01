import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { readAccess } from '../access/access.ts';
import type { Auth } from '../access/auth.ts';
import type { Account, Session, User } from '../access/access-types.ts';
import { apiError } from '../responses.ts';
import { readYaml } from '../storage/files.ts';
import { createWorkingCopies } from '../visual/working-copies.ts';

/**
 * `SNAGA_DEMO=on` opens the admin to everybody as one guest who can only look. A value with a mistake
 * stops the server: the person expects a demo and would get an ordinary site, or the other way round.
 */
export function isDemoMode(): boolean {
	const value = process.env.SNAGA_DEMO?.trim().toLowerCase() || 'off';
	if (value !== 'on' && value !== 'off') throw new Error('SNAGA_DEMO must be "on" or "off"');
	return value === 'on';
}

/** Where the strip above the admin leads: `SNAGA_DEMO_URL`. */
export function demoLink(): string | undefined {
	const value = process.env.SNAGA_DEMO_URL?.trim();
	if (!value) return undefined;
	const isWeb = URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);
	if (!isWeb) throw new Error('SNAGA_DEMO_URL must be an address with https://');
	return value;
}

const peopleSchema = z.array(
	z.strictObject({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), name: z.string().trim().min(1) }),
);
/** Made-up authors of the content, from `demo/people.yaml` of the site. */
export async function readDemoPeople(root: string): Promise<Account[]> {
	const file = await readYaml(join(root, 'demo/people.yaml'), peopleSchema);
	return (file?.data ?? []).map(({ id, name }) => ({
		id,
		name,
		email: `${id.toLowerCase()}@example.invalid`,
		roles: [],
		disabled: false,
		lastLogin: undefined,
	}));
}

const DEMO_ROLE = 'demo';
/** No account has such an id, so the database takes nothing that would belong to the guest. */
const guest = (visitor: string): User => ({
	id: `demo-${visitor}`,
	name: 'Demo visitor',
	email: 'demo@example.invalid',
	roles: [DEMO_ROLE],
});

const VISITOR = 'snaga_demo';
const visitorIn = (headers: Headers) =>
	/(?:^|;\s*)snaga_demo=([0-9a-f-]{36})(?:;|$)/.exec(headers.get('cookie') ?? '')?.[1];

/**
 * Everybody is the guest, whatever cookies they send. The only cookie that counts keeps apart what
 * visitors try out in previews: it gives no rights. Working copies stay in memory. `people` have
 * names and nothing else: they are not in the database, so nobody can sign in as one of them.
 */
export function withGuest(auth: Auth, people: Account[] = []): Auth {
	const getSession: Auth['getSession'] = async (headers): Promise<Session> => {
		const known = visitorIn(headers);
		const visitor = known ?? randomUUID();
		const secure = process.env.ORIGIN?.startsWith('https:') ? '; Secure' : '';
		return {
			id: `demo-${visitor}`,
			user: guest(visitor),
			setCookie: known ? [] : [`${VISITOR}=${visitor}; Path=/; HttpOnly; SameSite=Lax${secure}`],
		};
	};
	return {
		...auth,
		copies: createWorkingCopies(new DatabaseSync(':memory:')),
		getSession,
		account: (id) => people.find((one) => one.id === id),
		users: () => people,
		needsSetup: () => false,
	};
}

/** Sections about people and the server. */
const CLOSED_SECTIONS = ['git', 'utilities', 'users', 'roles'] as const;

/** Stops the server when the role of the guest is missing or gives more than a look. */
export async function requireDemoRole(root: string): Promise<void> {
	const file = `roles/${DEMO_ROLE}.yaml`;
	const access = await readAccess(root, guest('start'));
	const [role] = access.roles;
	if (!role) throw new Error(`SNAGA_DEMO needs the role of its visitors: ${file}`);
	const extra = [
		...Object.entries(role.sections)
			.filter(([, level]) => level !== 'view')
			.map(([section, level]) => `sections.${section}: ${level}`),
		...CLOSED_SECTIONS.filter((section) => role.sections[section]).map(
			(section) => `sections.${section}`,
		),
		...Object.entries(role.collections).flatMap(([collection, actions]) =>
			actions
				.filter((action) => action !== 'view' && action !== 'design')
				.map((action) => `collections.${collection}: ${action}`),
		),
		...Object.entries(role.team)
			.filter(([, actions]) => actions.length > 0)
			.map(([team]) => `team.${team}`),
		...role.seo.filter((action) => action !== 'view').map((action) => `seo: ${action}`),
		...role.submissions.map((action) => `submissions: ${action}`),
		...role.settings.map((action) => `settings: ${action}`),
	];
	if (extra.length > 0) {
		throw new Error(`${file} may only let people look. Remove from it: ${extra.join(', ')}`);
	}
}

/** Services that are off in a demo, and the variable that would turn each of them on. */
const services = { SMTP_URL: 'email', SSO_ISSUER: 'single sign-on', GIT_BRANCH: 'Git' };
export const ignoredServices = (env: NodeJS.ProcessEnv): string[] =>
	Object.entries(services)
		.filter(([name]) => env[name]?.trim())
		.map(([name, service]) => `SNAGA_DEMO is on, so ${service} is off and ${name} is ignored`);

/** `*` stands for one part of the path, `**` for everything that is left. */
const matcher = (patterns: readonly string[]) => {
	const all = patterns.map(
		(pattern) =>
			new RegExp(`^${pattern.replace(/\*+/g, (stars) => (stars === '*' ? '[^/]+' : '.*'))}$`),
	);
	return (path: string) => all.some((one) => one.test(path));
};

/**
 * The only requests besides GET that a demo answers, all of them POST. Each one only counts something
 * from what it was sent: nothing goes to the disk or the database. What a preview keeps in memory is
 * under the id of the visitor, so the next one does not meet it.
 */
export const DEMO_POSTS = [
	'seo/settings/preview',
	'seo/collections/*/preview',
	'seo/taxonomies/*/preview',
	'blueprints/*/*/check',
	'components/*/preview',
	'templates/*/variants/*/preview',
	'sections/*/variants/*/preview',
	'globals/*/preview',
	'navigation/*/preview',
] as const;
const isOpenPost = matcher(DEMO_POSTS);

/** What a demo does not show, also if the role would allow it: people, letters, logs and Git. */
const isHidden = matcher([
	'auth/**',
	...['users', 'groups', 'roles', 'git', 'utilities', 'profile'].flatMap((area) => [
		area,
		`${area}/**`,
	]),
	'notifications',
	'dashboard/widgets/updates',
	'forms/*/submissions',
	'forms/*/submissions/**',
	'collections/*/entries/*/shares',
	'collections/*/entries/*/reviewers',
	'collections/*/entries/*/activity',
	'settings/script-test',
	'settings/pages',
]);

/** Of a request that a demo answers. */
export const DEMO_BODY = 128 * 1024;
/** Such requests of one visitor in a minute. The admin sends one after each pause in typing. */
export const DEMO_REQUESTS = 120;

/** Entries that one visitor opens in a minute. */
export const DEMO_OPENED = 60;
export const isLiveEntry = matcher(['collections/*/entries/*/live']);

export const isReading = (method: string) => method === 'GET' || method === 'HEAD';

export const refuseInDemo = () => apiError(403, 'demo', 'This is a demo. Changes are not saved.');

/** What a demo does with a request to `/admin/api/<path>`. What nobody has decided about is closed. */
export function demoAnswerTo(method: string, path: string): 'open' | 'closed' | 'hidden' {
	if (isReading(method)) return isHidden(path) ? 'hidden' : 'open';
	return method === 'POST' && isOpenPost(path) ? 'open' : 'closed';
}
