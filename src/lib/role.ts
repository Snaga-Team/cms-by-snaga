/** What a role can hold. Shared by the server and the role editor. */
export const sections = [
	'pages',
	'collections',
	'taxonomies',
	'assets',
	'globals',
	'navigation',
	'templates',
	'blueprints',
	'forms',
	'git',
	'seo',
	'import',
	'addons',
	'utilities',
	'users',
	'roles',
	'settings',
] as const;
export type Section = (typeof sections)[number];

/** `design`: the elements of a page and their styles. What the elements say needs only `edit`. */
export const actions = ['view', 'create', 'edit', 'delete', 'publish', 'design'] as const;
export type Action = (typeof actions)[number];

/** `groups` and `roles` share the section Roles & groups. */
export const teamActions = {
	users: ['view', 'create', 'edit', 'delete', 'assign-roles', 'end-sessions', 'disable'],
	groups: ['view', 'create', 'edit', 'delete', 'manage-members'],
	roles: ['view', 'create', 'edit', 'delete', 'edit-permissions', 'view-users'],
} as const;
export type Team = keyof typeof teamActions;
export type TeamAction<T extends Team = Team> = (typeof teamActions)[T][number];
export const teams = Object.keys(teamActions) as Team[];

/**
 * The section SEO: what a role can change in it. Other parts of the settings bring actions of their
 * own. The SEO of an entry needs only the rights to the entry.
 */
export const seoActions = [
	'view',
	'metadata',
	'collections',
	'social',
	'indexing',
	'redirects',
	'schemas',
] as const;
export type SeoAction = (typeof seoActions)[number];

/**
 * Answers that people sent through forms hold personal data, so they have rights of their own: the
 * section Forms, even with Manage, opens only the forms.
 */
export const submissionActions = ['view', 'moderate', 'export'] as const;
export type SubmissionAction = (typeof submissionActions)[number];

/**
 * What runs code on the site. Visitors get it, and so do people of the CMS who are signed in there,
 * so neither View nor Manage of the section Settings gives these.
 */
export const settingsActions = ['integrations', 'scripts'] as const;
export type SettingsAction = (typeof settingsActions)[number];

export interface Role {
	title: string;
	description: string;
	/** Locales where the collection actions below apply. `all` includes sites added later. */
	sites: 'all' | string[];
	sections: Partial<Record<Section, 'view' | 'manage'>>;
	collections: Record<string, Action[]>;
	team: { [T in Team]?: TeamAction<T>[] };
	seo: SeoAction[];
	submissions: SubmissionAction[];
	settings: SettingsAction[];
}

/** One spelling for equal rights: a fixed order, and nothing that gives no right. */
export function normalizeRole(role: Role): Role {
	const pick = <T extends string>(all: readonly T[], chosen: readonly string[] = []) =>
		all.filter((item) => chosen.includes(item));
	const filled = ([, list]: [string, string[]]) => list.length > 0;
	return {
		title: role.title.trim(),
		description: role.description.trim(),
		sites: role.sites === 'all' ? 'all' : [...new Set(role.sites)].sort(),
		sections: Object.fromEntries(
			sections.filter((name) => role.sections[name]).map((name) => [name, role.sections[name]]),
		),
		collections: Object.fromEntries(
			Object.entries(role.collections)
				.map(([name, chosen]): [string, Action[]] => [name, pick(actions, chosen)])
				.filter(filled)
				.sort(([a], [b]) => (a < b ? -1 : 1)),
		),
		team: Object.fromEntries(
			teams
				.map((name): [string, string[]] => [name, pick(teamActions[name], role.team[name])])
				.filter(filled),
		),
		seo: pick(seoActions, role.seo),
		submissions: pick(submissionActions, role.submissions),
		settings: pick(settingsActions, role.settings),
	};
}

/** Adds or removes one action. Every action needs View, so they come and go together. */
export function toggleAction<T extends string>(chosen: readonly T[], action: T, on: boolean): T[] {
	if (on) return [...new Set([...chosen, 'view' as T, action])];
	return action === 'view' ? [] : chosen.filter((item) => item !== action);
}
