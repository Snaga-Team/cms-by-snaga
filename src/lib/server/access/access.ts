import { join } from 'node:path';
import { z } from 'zod';
import { GLOBALS, MENUS, PAGES, SECTIONS, TEMPLATES } from '../../admin-path.ts';
import {
	actions,
	sections,
	seoActions,
	settingsActions,
	submissionActions,
	teamActions,
	teams,
	type Action,
	type Role,
	type Section,
	type SeoAction,
	type SettingsAction,
	type SubmissionAction,
	type Team,
	type TeamAction,
} from '../../role.ts';
import type { User } from './auth.ts';
import { readYamlCached } from '../storage/files.ts';

export type { Action, Role, Section } from '../../role.ts';

/** The built-in role. It has no file. */
export const ADMIN = 'admin';
export const roleHandlePattern = /^[a-z0-9_-]+$/;

const withView = <T extends string>(names: readonly T[]) =>
	z
		.array(z.enum(names))
		.refine(
			(chosen) => chosen.length === 0 || (chosen as string[]).includes('view'),
			'Other actions need view',
		);

export const roleSchema = z.strictObject({
	title: z.string().trim().min(1, 'Role name is required').max(60, 'Role name is too long'),
	description: z.string().trim().max(200, 'Description is too long').default(''),
	sites: z.union([z.literal('all'), z.array(z.string())]).default([]),
	sections: z.partialRecord(z.enum(sections), z.enum(['view', 'manage'])).default({}),
	collections: z.record(z.string(), withView(actions)).default({}),
	team: z
		.strictObject({
			users: withView(teamActions.users).optional(),
			groups: withView(teamActions.groups).optional(),
			roles: withView(teamActions.roles).optional(),
		})
		.default({}),
	seo: withView(seoActions).default([]),
	submissions: withView(submissionActions).default([]),
	settings: z.array(z.enum(settingsActions)).default([]),
});

export interface Access {
	/** The built-in role: everything is allowed and no file can take that away. */
	admin: boolean;
	roles: Role[];
}

/**
 * Reads `roles/<handle>.yaml` for each role of the user. A role without a file gives nothing. A
 * broken file throws: guessing what it meant could open more than its author wanted.
 */
export async function readAccess(root: string, user: User): Promise<Access> {
	if (user.roles.includes(ADMIN)) return { admin: true, roles: [] };
	const roles: Role[] = [];
	for (const handle of user.roles) {
		if (!roleHandlePattern.test(handle)) continue;
		const file = await readYamlCached(join(root, 'roles', `${handle}.yaml`), roleSchema);
		if (file) roles.push(file.data);
	}
	return { admin: false, roles };
}

const areas: Record<string, Section | undefined> = {
	[GLOBALS]: 'globals',
	[MENUS]: 'navigation',
	[TEMPLATES]: 'templates',
	[SECTIONS]: 'templates',
};
/**
 * The only place that decides about content. The section, the action, the collection and the site
 * must meet in one role.
 */
export function can(access: Access, action: Action, collection: string, locale: string): boolean {
	if (access.admin) return true;
	// These have no actions of their own: the section is the right, in all locales.
	const own = areas[collection];
	if (own) return canSection(access, own, action === 'view' ? 'view' : 'manage');
	const section = collection === PAGES ? 'pages' : 'collections';
	return access.roles.some(
		({ sites, sections, collections }) =>
			sections[section] !== undefined &&
			(sites === 'all' || sites.includes(locale)) &&
			Object.hasOwn(collections, collection) &&
			collections[collection]!.includes(action),
	);
}

/** Rights over users, groups and roles. Like in `can`, the section must be open in the same role. */
export function canTeam<T extends Team>(access: Access, team: T, action: TeamAction<T>): boolean {
	if (access.admin) return true;
	return access.roles.some(
		({ sections, team: rights }) =>
			sections[team === 'users' ? 'users' : 'roles'] !== undefined &&
			(rights[team] as string[] | undefined)?.includes(action),
	);
}

/**
 * Rights inside the section SEO. All but `view` and `redirects` are given by site: with a
 * locale the role must cover it, and an empty one stands for what all sites share.
 */
export function canSeo(access: Access, action: SeoAction, locale?: string): boolean {
	if (access.admin) return true;
	return access.roles.some(
		({ sections, sites, seo }) =>
			sections.seo !== undefined &&
			(action === 'view' ||
				(seo.includes(action) &&
					(locale === undefined || sites === 'all' || sites.includes(locale)))),
	);
}

/** Rights over the answers of all forms. Neither View nor Manage of the section Forms gives them. */
export function canSubmissions(access: Access, action: SubmissionAction): boolean {
	if (access.admin) return true;
	return access.roles.some(
		({ sections, submissions }) => sections.forms !== undefined && submissions.includes(action),
	);
}

/** Rights over what runs code on the site, see `settingsActions`. */
export function canSettings(access: Access, action: SettingsAction): boolean {
	if (access.admin) return true;
	return access.roles.some(
		({ sections, settings }) => sections.settings !== undefined && settings.includes(action),
	);
}

export function canSection(access: Access, section: Section, level: 'view' | 'manage'): boolean {
	if (access.admin) return true;
	return access.roles.some(({ sections }) =>
		level === 'view' ? sections[section] !== undefined : sections[section] === 'manage',
	);
}

/** Sections shown in the menu. Dashboard is open to everyone and is not listed. */
export function visibleSections(access: Access): Section[] {
	return sections.filter((section) => canSection(access, section, 'view'));
}

/**
 * True when `next` allows something that neither `previous` nor the person who saves it has.
 * Otherwise the right to edit roles would be a way to get every other right.
 */
export function givesMoreThan(
	access: Access,
	next: Role,
	previous: Role | undefined,
	locales: string[],
): boolean {
	const after: Access = { admin: false, roles: [next] };
	const before: Access = { admin: false, roles: previous ? [previous] : [] };
	const adds = (allowed: (who: Access) => boolean) =>
		allowed(after) && !allowed(before) && !allowed(access);
	// `*` is never a locale: only `sites: all` covers it, so it stands for the sites of the future.
	const everywhere = new Set([...locales, ...(next.sites === 'all' ? [] : next.sites), '*']);
	return (
		sections.some((section) =>
			(['view', 'manage'] as const).some((level) => adds((who) => canSection(who, section, level))),
		) ||
		teams.some((team) =>
			teamActions[team].some((action) => adds((who) => canTeam(who, team, action))),
		) ||
		seoActions.some((action) =>
			[...everywhere].some((locale) => adds((who) => canSeo(who, action, locale))),
		) ||
		submissionActions.some((action) => adds((who) => canSubmissions(who, action))) ||
		settingsActions.some((action) => adds((who) => canSettings(who, action))) ||
		Object.keys(next.collections).some((collection) =>
			actions.some((action) =>
				[...everywhere].some((locale) => adds((who) => can(who, action, collection, locale))),
			),
		)
	);
}

/** Whoever adds people has to see whom, so the right to view users is needed too. */
export const managesMembers = (access: Access) =>
	canTeam(access, 'groups', 'view') &&
	canTeam(access, 'groups', 'manage-members') &&
	canTeam(access, 'users', 'view');
