import {
	normalizeRole,
	toggleAction,
	type Action,
	type Role,
	type Section,
	type Team,
	type TeamAction,
} from '../../role.ts';
import type { RoleView } from '../../server/access/roles-types.ts';
import { api, type ApiResult } from '../api.ts';
import { navigation } from '../navigation.ts';

export const sectionLabels = new Map(
	navigation.flatMap(({ items }) => items.map((i) => [i.path, i.label])),
);
export const roleHeadingClass = 'font-display text-2xl font-semibold';
export const describeUsers = (count: number) =>
	count === 1 ? '1 person has this role.' : `${count} people have this role.`;

const text = (role: Role) => JSON.stringify(normalizeRole(role));

/** The role that a person edits, on top of the version that is stored. */
export class RoleForm {
	readonly handle: RoleView['handle'];
	readonly may: RoleView['may'];
	readonly users: RoleView['users'];
	readonly sites: RoleView['sites'];
	readonly collections: RoleView['collections'];

	stored: RoleView;
	draft: Role;
	saving = $state(false);
	failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();
	/** A deleted role has nothing to save. */
	removed = $state(false);

	dirty = $derived.by(() => !this.removed && text(this.draft) !== text(this.stored.role));
	locked = $derived.by(() => !this.may.permissions);
	/** The site and the admin share a domain, so code of the site can do what its visitor can. */
	runsCode = $derived.by(
		() => this.draft.sections.settings !== undefined && this.draft.settings.length > 0,
	);

	/** Only the start: a newer version needs a new form. */
	constructor(view: RoleView) {
		this.handle = view.handle;
		this.may = view.may;
		this.users = view.users;
		this.sites = view.sites;
		this.collections = view.collections;
		this.stored = $state.raw(view);
		this.draft = $state(structuredClone(view.role));
	}

	errorOf = (field: string) =>
		this.failure?.errors.find((error) => error.handle === field)?.message;

	/** Nothing when there is nothing to save. */
	async save() {
		if (this.saving || !this.dirty) return;
		this.saving = true;
		this.failure = undefined;
		const result = await api('PUT', `roles/${this.handle}`, {
			...$state.snapshot(this.draft),
			seen: this.stored.seen,
		});
		this.saving = false;
		if (!result.ok) {
			this.failure = result;
			return result;
		}
		this.stored = result.data;
		this.draft = structuredClone(result.data.role);
		return result;
	}

	discard() {
		this.draft = structuredClone(this.stored.role);
		this.failure = undefined;
	}

	setSite(locale: string, on: boolean) {
		const chosen = this.draft.sites === 'all' ? [] : this.draft.sites;
		this.draft.sites = on ? [...chosen, locale] : chosen.filter((item) => item !== locale);
	}

	setAllSites(on: boolean) {
		this.draft.sites = on ? 'all' : this.sites.map(({ locale }) => locale);
	}

	setSection(section: Section, level: 'view' | 'manage', on: boolean) {
		if (on) this.draft.sections[section] = level;
		else if (level === 'manage') this.draft.sections[section] = 'view';
		else delete this.draft.sections[section];
	}

	setAction(collection: string, action: Action, on: boolean) {
		const chosen = this.draft.collections[collection] ?? [];
		this.draft.collections[collection] = toggleAction(chosen, action, on);
	}

	hasTeam(team: Team, action: string) {
		return (this.draft.team[team] as string[] | undefined)?.includes(action) ?? false;
	}

	setTeam(team: Team, action: string, on: boolean) {
		const chosen: TeamAction[] = this.draft.team[team] ?? [];
		this.draft.team = {
			...this.draft.team,
			[team]: toggleAction(chosen, action as TeamAction, on),
		};
	}
}
