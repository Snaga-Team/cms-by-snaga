import type {
	Action,
	Role,
	Section,
	SeoAction,
	SettingsAction,
	SubmissionAction,
	Team,
} from '../../role.ts';

const list = new Intl.ListFormat('en', { type: 'conjunction' });

export const siteName = languageName;
/** In the order of the project. Sites that are no longer in it come last. */
export function chosenSites(chosen: string[], project: { locale: string }[]): string[] {
	const known = project.map(({ locale }) => locale);
	return [
		...known.filter((locale) => chosen.includes(locale)),
		...chosen.filter((locale) => !known.includes(locale)),
	];
}
export const siteNames = (sites: Role['sites'], project: { locale: string }[]) =>
	sites === 'all'
		? 'All sites'
		: list.format(chosenSites(sites, project).map(siteName)) || 'No sites';
export const joinNames = (items: string[]) => list.format(items);

export const actionLabels: Record<Action, string> = {
	view: 'View',
	create: 'Create',
	edit: 'Edit',
	delete: 'Delete',
	publish: 'Publish',
	design: 'Structure and styles',
};

/** What a section covers. For sections without a text the sites of the role are shown. */
export const scopes: Partial<Record<Section, string>> = {
	pages: 'Use collection permissions',
	collections: 'Use collection permissions',
	taxonomies: 'Terms only',
	navigation: 'Menus and items',
	templates: 'Layouts and shared sections',
	blueprints: 'Content schema',
	forms: 'Submissions are below',
	git: 'Commit, push and topbar status',
	seo: 'Actions are below',
	import: 'Also needs Create in target collections',
	addons: 'Read only',
	utilities: 'Cache, logs and sessions',
	users: 'Actions are on the Team tab',
	roles: 'Actions are on the Team tab',
	settings: 'Scripts require separate permission',
};
import { languageName } from '../../language-names.ts';

/** Without View: that is the section itself. */
export const seoRows: { action: Exclude<SeoAction, 'view'>; label: string }[] = [
	{ action: 'metadata', label: 'Manage global metadata' },
	{ action: 'collections', label: 'Manage SEO of collections' },
	{ action: 'social', label: 'Manage social sharing' },
	{ action: 'indexing', label: 'Manage indexing' },
	{ action: 'redirects', label: 'Manage redirects' },
	{ action: 'schemas', label: 'Manage structured data' },
];

export const submissionRows: { action: SubmissionAction; label: string }[] = [
	{ action: 'view', label: 'View submissions' },
	{ action: 'moderate', label: 'Moderate submissions' },
	{ action: 'export', label: 'Export submissions' },
];

export const settingsRows: { action: SettingsAction; label: string }[] = [
	{ action: 'integrations', label: 'Manage integrations' },
	{ action: 'scripts', label: 'Manage custom scripts' },
];

export const teamRows: { team: Team; label: string; note: string }[] = [
	{ team: 'users', label: 'Users', note: 'Create sends an invitation' },
	{ team: 'groups', label: 'Groups', note: 'Membership managed separately' },
	{ team: 'roles', label: 'Roles', note: 'Permissions managed separately' },
];
export const teamExtras = [
	{ team: 'users', action: 'assign-roles', label: 'Change assigned roles' },
	{ team: 'groups', action: 'manage-members', label: 'Manage group members' },
	{ team: 'roles', action: 'edit-permissions', label: 'Edit role permissions' },
	{ team: 'users', action: 'end-sessions', label: 'End user sessions' },
	{ team: 'users', action: 'disable', label: 'Disable accounts' },
	{ team: 'roles', action: 'view-users', label: 'View assigned users' },
] as const;
