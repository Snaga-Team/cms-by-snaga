import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { PageChoice } from '../../server/seo/seo-types.ts';
import type { SettingsValues, SettingsView } from '../../server/settings/settings-types.ts';
import type { SitesReview } from '../../server/settings/site-changes.ts';
import {
	integrationKey,
	type CustomScript,
	type Integration,
	type Provider,
} from '../../scripts.ts';
import { parseDomain, parsePrefix, siteProblems, type Site } from '../../sites.ts';
import { api } from '../api.ts';
import { siteName } from '../access/roles.ts';

export type SettingsTab = 'general' | 'sites' | 'branding' | 'integrations' | 'scripts';
type Name = keyof SettingsValues;
const tabs: Record<Name, SettingsTab> = {
	name: 'general',
	time_zone: 'general',
	date_format: 'general',
	sites: 'sites',
	logo: 'branding',
	accent: 'branding',
	integrations: 'integrations',
	scripts: 'scripts',
	search: 'general',
};
export const tabOf = (name: string): SettingsTab => tabs[name.split('.')[0] as Name] ?? 'general';

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** What the person typed, as it is stored. A mistake stays as it is. */
export const normalSite = ({ locale, prefix, domain }: Site): Site => ({
	locale,
	prefix: parsePrefix(prefix) ?? prefix,
	...(domain !== undefined && { domain: parseDomain(domain) ?? domain }),
});

/** Changes of the person on top of a list that somebody else has saved. */
function rebaseList<T>(
	base: T[],
	mine: T[],
	theirs: T[],
	keyOf: (item: T) => string,
	normal: (item: T) => T = (item) => item,
): T[] {
	const of = (list: T[], key: string) => list.find((item) => keyOf(item) === key);
	const kept = theirs.flatMap((item) => {
		const before = of(base, keyOf(item));
		const now = of(mine, keyOf(item));
		if (!now) return before ? [] : [item];
		return [same(before, normal(now)) ? item : now];
	});
	const added = mine.filter((item) => !of(base, keyOf(item)) && !of(theirs, keyOf(item)));
	return [...kept, ...added];
}

/** An empty form of a provider is not a setting yet. */
const normalIntegrations = (list: Integration[]): Integration[] =>
	list
		.map((one) => ({ ...one, id: one.id.trim().toUpperCase() }))
		.filter(({ id, enabled }) => id !== '' || enabled);
const normalScript = (script: CustomScript): CustomScript => ({
	...script,
	name: script.name.trim(),
	description: script.description.trim(),
});

/** The settings of the project in the hands of a person. One draft for all tabs. */
export class SettingsForm {
	view = $state.raw<SettingsView>()!;
	values = $state.raw<SettingsValues>()!;
	/** By name of the setting, for a site also by locale: `sites.fr.prefix`. */
	errors = $state.raw<Record<string, string>>({});
	message = $state('');
	saving = $state(false);
	/** The language that is open on the tab Sites. */
	locale = $state('');
	/** What is open on the tab Integrations. */
	provider = $state<Provider>('google_analytics');
	integrationSite = $state('');
	/** The script that is open on the tab Custom scripts. */
	scriptId = $state<string>();
	/** Pages that scripts stand on, by id. */
	pages = $state.raw<Record<string, PageChoice>>({});
	/** What the change of languages does. The person has to look at it first. */
	review = $state.raw<SitesReview>();
	/** Files that were chosen here or are saved. */
	files = $state.raw<Record<string, AssetRow>>({});

	constructor(view: SettingsView) {
		this.start(view);
	}
	private start(view: SettingsView) {
		this.view = view;
		this.values = view.values;
		this.errors = {};
		if (!view.values.sites.some(({ locale }) => locale === this.locale)) {
			this.locale = (view.values.sites[1] ?? view.values.sites[0]!).locale;
		}
		if (!view.values.sites.some(({ locale }) => locale === this.integrationSite)) {
			this.integrationSite = view.values.sites[0]!.locale;
		}
		if (!view.values.scripts.some(({ id }) => id === this.scriptId)) {
			this.scriptId = view.values.scripts[0]?.id;
		}
		this.pages = {
			...this.pages,
			...Object.fromEntries(view.pages.map((page) => [page.entry!, page])),
		};
		this.learnFiles(view.files);
	}
	learnFiles = (rows: AssetRow[]) => {
		this.files = { ...this.files, ...Object.fromEntries(rows.map((row) => [row.id, row])) };
	};

	get origin(): string {
		return this.view.values.sites[0]!.locale;
	}
	readonly changes = $derived.by((): Partial<SettingsValues> => {
		const now = {
			...this.values,
			name: this.values.name.trim(),
			sites: this.values.sites.map(normalSite),
			integrations: normalIntegrations(this.values.integrations),
			scripts: this.values.scripts.map(normalScript),
		};
		return Object.fromEntries(
			Object.entries(now).filter(([name, value]) => !same(value, this.view.values[name as Name])),
		);
	});
	readonly dirty = $derived.by(() => Object.keys(this.changes).length > 0);
	/** Tabs with something that is not saved. */
	readonly editedTabs = $derived.by(() => new Set(Object.keys(this.changes).map(tabOf)));

	set<K extends Name>(name: K, value: SettingsValues[K]) {
		this.values = { ...this.values, [name]: value };
		// Two languages can share one mistake, so all of them go with any change of the list.
		this.errors = Object.fromEntries(
			Object.entries(this.errors).filter(([key]) => key.split('.')[0] !== name),
		);
	}
	setSite(locale: string, change: Partial<Omit<Site, 'locale'>>) {
		const next = this.values.sites.map((site) =>
			site.locale === locale ? { ...site, ...change } : site,
		);
		this.set('sites', next);
	}
	addSite(site: Site) {
		this.set('sites', [...this.values.sites, site]);
		this.locale = site.locale;
	}
	removeSite(locale: string) {
		const { sites } = this.values;
		const index = sites.findIndex((site) => site.locale === locale);
		this.set('sites', sites.toSpliced(index, 1));
		if (this.locale === locale) this.locale = sites[index - 1]!.locale;
	}
	integrationAt(provider: Provider, site: string): Integration {
		const key = integrationKey({ provider, site });
		return (
			this.values.integrations.find((one) => integrationKey(one) === key) ?? {
				provider,
				site,
				id: '',
				enabled: false,
				consent: provider === 'google_analytics' ? 'analytics' : 'marketing',
			}
		);
	}
	setIntegration(change: Partial<Pick<Integration, 'id' | 'enabled' | 'consent'>>) {
		const next = { ...this.integrationAt(this.provider, this.integrationSite), ...change };
		const { integrations } = this.values;
		const index = integrations.findIndex((one) => integrationKey(one) === integrationKey(next));
		this.set('integrations', index < 0 ? [...integrations, next] : integrations.with(index, next));
	}

	readonly script = $derived.by(() => this.values.scripts.find(({ id }) => id === this.scriptId));
	setScript(change: Partial<Omit<CustomScript, 'id'>>) {
		const next = this.values.scripts.map((script) =>
			script.id === this.scriptId ? { ...script, ...change } : script,
		);
		this.set('scripts', next);
	}
	addScript() {
		const bytes = crypto.getRandomValues(new Uint8Array(6));
		const id = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const script: CustomScript = {
			id,
			name: '',
			description: '',
			enabled: false,
			place: 'body_end',
			sites: 'all',
			environment: 'production',
			on: 'all',
			collections: [],
			pages: [],
			consent: 'functional',
			code: '',
		};
		this.set('scripts', [...this.values.scripts, script]);
		this.scriptId = id;
	}
	removeScript() {
		const { scripts } = this.values;
		const index = scripts.findIndex(({ id }) => id === this.scriptId);
		const next = scripts.toSpliced(index, 1);
		this.set('scripts', next);
		this.scriptId = (next[index] ?? next[index - 1])?.id;
	}
	moveScript(id: string, to: number) {
		const { scripts } = this.values;
		const index = scripts.findIndex((script) => script.id === id);
		if (index < 0 || to < 0 || to >= scripts.length) return;
		this.set('scripts', scripts.toSpliced(index, 1).toSpliced(to, 0, scripts[index]!));
	}
	/** The path of a mistake names a place in the list that was sent, the screen needs its key. */
	private nameOf(handle: string, sent: Partial<SettingsValues>): string {
		const [name, index, ...rest] = handle.replace(/^changes\./, '').split('.');
		if (name === 'sites') return [name, index, ...rest].join('.');
		const script = name === 'scripts' && sent.scripts?.[Number(index)];
		if (script) return ['scripts', script.id, rest[0]].join('.');
		const integration = name === 'integrations' && sent.integrations?.[Number(index)];
		if (integration) return ['integrations', integrationKey(integration), rest[0]].join('.');
		return name!;
	}
	/** Deletes the translations of a deleted language now. The rest of the draft stays. */
	erase = async (locale: string): Promise<string | undefined> => {
		const { version } = this.view;
		const path = `settings/deleted-sites/${locale}` as const;
		const result = await api('DELETE', path, { version });
		if (!result.ok) return result.message;
		this.rebase(result.data);
		return undefined;
	};
	private rebase(current: SettingsView) {
		const { changes, view, locale, scriptId } = this;
		const { sites, integrations, scripts } = changes;
		this.start(current);
		this.values = {
			...current.values,
			...changes,
			...(sites && {
				sites: rebaseList(
					view.values.sites,
					sites,
					current.values.sites,
					({ locale }) => locale,
					normalSite,
				),
			}),
			...(integrations && {
				integrations: rebaseList(
					view.values.integrations,
					integrations,
					current.values.integrations,
					integrationKey,
				),
			}),
			...(scripts && {
				scripts: rebaseList(view.values.scripts, scripts, current.values.scripts, ({ id }) => id),
			}),
		};
		if (this.values.scripts.some(({ id }) => id === scriptId)) this.scriptId = scriptId;
		if (this.values.sites.some((site) => site.locale === locale)) this.locale = locale;
	}
	/** The same rules as on the server, and texts that are no address at all. */
	private checkSites(sites: Site[]) {
		const bad = sites
			.filter(({ prefix }) => parsePrefix(prefix) === undefined)
			.map(({ locale }) => ({
				handle: `${locale}.prefix`,
				message: 'Use letters a–z, digits and hyphens, such as /fr',
			}));
		const found =
			bad.length > 0
				? bad
				: siteProblems(sites, this.origin, this.view.primary, siteName, this.view.values.sites);
		return Object.fromEntries(found.map(({ handle, message }) => [`sites.${handle}`, message]));
	}
	discard = () => {
		this.start(this.view);
		this.message = '';
	};
	/** `answer`: what the person said to the review of the languages. */
	save = async (answer?: { seen: string; redirect: boolean }): Promise<boolean> => {
		if (this.saving || !this.dirty) return !this.saving;
		this.saving = true;
		this.message = '';
		const { changes, view } = this;
		this.errors = changes.sites ? this.checkSites(changes.sites) : {};
		if (Object.keys(this.errors).length > 0) {
			this.saving = false;
			return false;
		}
		const { version, scriptsVersion } = view;
		const body = { changes, version, scriptsVersion, ...answer };
		const result = await api('PUT', 'settings', body);
		if (result.ok) {
			this.start(result.data);
			// The header, the colors and the dates are on every screen.
			await invalidateAll();
			this.saving = false;
			toast.success('Settings saved');
			return true;
		}
		this.saving = false;
		const { current, review } = (result.details ?? {}) as {
			current?: SettingsView;
			review?: SitesReview;
		};
		if (review) this.review = review;
		else if (current) {
			this.rebase(current);
			this.message =
				'Someone else saved the settings meanwhile. Their changes are here now. Check yours and save again.';
		} else if (result.errors.length > 0) {
			this.errors = Object.fromEntries(
				result.errors.map(({ handle, message }) => [this.nameOf(handle, changes), message]),
			);
		} else this.message = result.message;
		return false;
	};
}
