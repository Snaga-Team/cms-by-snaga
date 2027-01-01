/** Which screen stands at an address. Each screen is a file of its own, loaded when first opened. */
import type { ComponentProps } from 'svelte';
import { PAGES } from '../admin-path.ts';
import { navigation, sectionIn } from './navigation.ts';
import type { SettingsTab } from './settings/settings-form.svelte.ts';

export const screens = {
	AllEntries: () => import('./dashboard/AllEntries.svelte'),
	Assets: () => import('./assets/Assets.svelte'),
	Blueprint: () => import('./blueprints/Blueprint.svelte'),
	Blueprints: () => import('./blueprints/Blueprints.svelte'),
	CollectionSettings: () => import('./content/CollectionSettings.svelte'),
	Collections: () => import('./content/Collections.svelte'),
	Component: () => import('./visual/ComponentPage.svelte'),
	Components: () => import('./visual/Components.svelte'),
	Dashboard: () => import('./dashboard/Dashboard.svelte'),
	DeletedAssets: () => import('./assets/DeletedAssets.svelte'),
	DeletedEntries: () => import('./content/DeletedEntries.svelte'),
	DeletedThings: () => import('./content/DeletedThings.svelte'),
	Entries: () => import('./content/Entries.svelte'),
	Entry: () => import('./content/Entry.svelte'),
	Fieldsets: () => import('./blueprints/Fieldsets.svelte'),
	Form: () => import('./forms/Form.svelte'),
	Forms: () => import('./forms/Forms.svelte'),
	Git: () => import('./git/Git.svelte'),
	Globals: () => import('./globals/Globals.svelte'),
	Group: () => import('./access/Group.svelte'),
	Groups: () => import('./access/Groups.svelte'),
	ImportCsv: () => import('./import/ImportCsv.svelte'),
	ImportPreview: () => import('./import/ImportPreview.svelte'),
	ImportResult: () => import('./import/ImportResult.svelte'),
	Imports: () => import('./import/Imports.svelte'),
	ImportWordPress: () => import('./import/ImportWordPress.svelte'),
	Menus: () => import('./navigation/Menus.svelte'),
	NotFound: () => import('./NotFound.svelte'),
	PageTree: () => import('./content/PageTree.svelte'),
	Profile: () => import('./access/Profile.svelte'),
	Restricted: () => import('./Restricted.svelte'),
	Role: () => import('./access/Role.svelte'),
	Roles: () => import('./access/Roles.svelte'),
	Seo: () => import('./seo/Seo.svelte'),
	SetPage: () => import('./globals/SetPage.svelte'),
	Settings: () => import('./settings/Settings.svelte'),
	SignInMethods: () => import('./access/SignInMethods.svelte'),
	Submission: () => import('./forms/Submission.svelte'),
	Submissions: () => import('./forms/Submissions.svelte'),
	Taxonomies: () => import('./taxonomies/Taxonomies.svelte'),
	TemplatePage: () => import('./templates/TemplatePage.svelte'),
	Templates: () => import('./templates/Templates.svelte'),
	Terms: () => import('./taxonomies/Terms.svelte'),
	Theme: () => import('./styles/Theme.svelte'),
	User: () => import('./access/User.svelte'),
	Users: () => import('./access/Users.svelte'),
	Utilities: () => import('./utilities/Utilities.svelte'),
	WordPressResult: () => import('./import/WordPressResult.svelte'),
};

type ScreenName = keyof typeof screens;
type PropsOf<N extends ScreenName> = ComponentProps<
	Awaited<ReturnType<(typeof screens)[N]>>['default']
>;

export interface Address {
	/** After `/admin/`. An empty one is Dashboard. */
	path: string;
	view: string | null;
	locale: string | null;
	variant: string | null;
	field: string | null;
	tab: string | null;
	/** Id of the person. */
	me: string;
	/** Sections they have rights to. */
	sections: readonly string[];
}

interface Match {
	screen: ScreenName;
	/** The screen is made anew when this changes, and keeps its state while it does not. */
	key: string;
	props: Record<string, unknown>;
	/** The screen also takes the data of the admin. */
	takesData: boolean;
	/** Editors take the whole window, without the common header and menu. */
	bare: boolean;
}

interface Options {
	/** What, besides the screen itself, makes it a new one. */
	key?: string;
	takesData?: boolean;
	bare?: boolean;
}

function open<N extends ScreenName>(
	screen: N,
	props: Omit<PropsOf<N>, 'data'>,
	{ key = '', takesData = false, bare = false }: Options = {},
): Match {
	return { screen, key: `${screen} ${key}`, props, takesData, bare };
}

function seoProps([, kind, handle, ...rest]: string[]): PropsOf<'Seo'> | undefined {
	if (rest.length > 0) return undefined;
	if (handle && (kind === 'collections' || kind === 'taxonomies')) {
		return { tab: 'collections', owner: { kind, handle } };
	}
	if (handle !== undefined) return undefined;
	if (kind === undefined) return { tab: 'general' };
	const isTab =
		kind === 'collections' ||
		kind === 'social' ||
		kind === 'indexing' ||
		kind === 'redirects' ||
		kind === 'structured-data';
	return isTab ? { tab: kind } : undefined;
}

/** Nothing for an address that no screen has. */
export function matchScreen(address: Address): Match | undefined {
	const { path, view, locale, variant, field, tab, me, sections } = address;
	const parts = path.split('/');
	const [area, second, third, fourth] = parts;
	const count = parts.length;
	const section = sectionIn(path);
	const item = navigation.flatMap(({ items }) => items).find((i) => i.path === section);
	const allowed = item !== undefined && (item.path === '' || sections.includes(item.path));
	/** Pages have a section of their own. */
	const isMisplaced = area === 'collections' && second === PAGES;
	const seesBlueprints = sections.includes('blueprints');
	const seesSeo = sections.includes('seo');
	const deleted = (thing: PropsOf<'DeletedThings'>['thing']) =>
		open('DeletedThings', { thing, path }, { key: path });

	if (allowed) {
		const editor = { takesData: true, bare: true, key: `${path} ${locale}` };
		if (area === 'pages' && count === 2) {
			return open('Entry', { collection: PAGES, entry: second!, locale }, editor);
		}
		if (!isMisplaced && area === 'collections' && count === 3) {
			return open('Entry', { collection: second!, entry: third!, locale }, editor);
		}
		if ((area === 'templates' || area === 'sections') && count === 2) {
			return open(
				'TemplatePage',
				{ area, handle: second!, variant: variant ?? 'default' },
				{ takesData: true, bare: true, key: `${path} ${variant}` },
			);
		}
	}

	if (path === 'profile') return open('Profile', {});
	if (path === 'profile/sign-in') return open('SignInMethods', {});
	if (path === '') return open('Dashboard', {});
	// Also for someone who has only Pages: the server gives what they may see.
	if (path === 'entries') return open('AllEntries', { me });
	if (!allowed && (area === 'users' || area === 'roles')) return open('Restricted', {});
	// No section of the menu has such an address.
	if (!item) return undefined;
	if (!allowed || isMisplaced) return open('NotFound', { thing: 'Page' });

	if (area === 'collections' && count === 1) return open('Collections', {});
	if (area === 'collections' && count === 2) {
		const collection = second!;
		const key = collection;
		if (view === 'deleted') return open('DeletedEntries', { collection }, { key });
		if (view === 'settings') {
			return open('CollectionSettings', { collection, seesBlueprints, seesSeo }, { key });
		}
		return open('Entries', { collection }, { key });
	}
	if (path === 'pages') {
		if (view === 'deleted') return open('DeletedEntries', { collection: PAGES });
		if (view === 'settings') {
			return open('CollectionSettings', { collection: PAGES, seesBlueprints, seesSeo });
		}
		return view === 'list' ? open('Entries', { collection: PAGES }) : open('PageTree', {});
	}
	if (path === 'assets') {
		return view === 'deleted' ? open('DeletedAssets', {}) : open('Assets', {});
	}
	if (area === 'taxonomies' && count <= 2) {
		if (view === 'deleted') return deleted(second ? 'term' : 'taxonomy');
		return second
			? open('Terms', { taxonomy: second, seesSeo }, { key: second })
			: open('Taxonomies', {});
	}
	if (path === 'forms') return view === 'deleted' ? deleted('form') : open('Forms', {});
	if (area === 'forms' && (count === 2 || (third === 'settings' && count === 3))) {
		// One draft for both tabs.
		const formTab = third === 'settings' ? 'settings' : 'fields';
		return open('Form', { handle: second!, tab: formTab }, { key: second! });
	}
	if (area === 'forms' && third === 'submissions' && count <= 4) {
		return fourth
			? open('Submission', { handle: second!, id: fourth }, { key: path })
			: open('Submissions', { handle: second! }, { key: path });
	}
	if (path === 'globals') return view === 'deleted' ? deleted('global set') : open('Globals', {});
	if (path === 'navigation') return view === 'deleted' ? deleted('menu') : open('Menus', {});
	if ((area === 'globals' || area === 'navigation') && count === 2) {
		return open('SetPage', { area, handle: second!, locale }, { key: `${path} ${locale}` });
	}
	if (path === 'templates' || path === 'sections') {
		if (view === 'deleted') return deleted(path === 'templates' ? 'template' : 'shared section');
		return open('Templates', { area: path }, { key: path });
	}
	if (path === 'components') return open('Components', {});
	if (area === 'components' && count === 2) {
		return open('Component', { handle: second! }, { key: path });
	}
	if (path === 'theme') return open('Theme', { me });
	if (path === 'blueprints') return open('Blueprints', {});
	if (path === 'blueprints/fieldsets') return open('Fieldsets', {});
	if (area === 'blueprints' && count === 3) {
		return open('Blueprint', { path }, { key: `${path} ${field}` });
	}
	// One screen for all tabs: it holds edits that are not saved yet.
	const seo = area === 'seo' ? seoProps(parts) : undefined;
	if (seo) return open('Seo', seo);
	// One draft for all tabs.
	if (/^settings(\/(sites|branding|integrations|scripts))?$/.test(path)) {
		return open('Settings', { tab: (second ?? 'general') as SettingsTab });
	}
	if (path === 'git') return open('Git', {});
	if (path === 'utilities') return open('Utilities', {});
	if (path === 'import') return open('Imports', {});
	if (path === 'import/wordpress') return open('ImportWordPress', { step: 'export' });
	if (path === 'import/wordpress/upload') return open('ImportWordPress', { step: 'upload' });
	if (path === 'import/csv') return open('ImportCsv', { step: 'template' });
	if (path === 'import/csv/upload') return open('ImportCsv', { step: 'upload' });
	const wordpress = /^import\/wordpress\/([^/]+)(?:\/(entries|choose))?$/.exec(path);
	if (wordpress) {
		const id = wordpress[1]!;
		const tab = (wordpress[2] ?? 'overview') as 'overview' | 'choose' | 'entries';
		return open('WordPressResult', { id, tab }, { key: `import/wordpress/${id}` });
	}
	const preview = /^import\/([^/]+)\/preview(?:\/([^/]+))?$/.exec(path);
	if (preview) {
		const [, importId, entry] = preview;
		return open(
			'ImportPreview',
			{ id: importId!, entry },
			// The list and the tab stay while the person goes from entry to entry.
			{ key: `import/${importId}/preview` },
		);
	}
	const report = /^import\/[^/]+(?:\/(entries|log))?$/.exec(path);
	if (report) {
		const tab = (report[1] ?? 'overview') as 'overview' | 'entries' | 'log';
		return open('ImportResult', { id: second!, tab }, { key: `import/${second}` });
	}
	if (area === 'users' && count === 1) return open('Users', { me });
	if (area === 'users' && count === 2) {
		return open('User', { id: second! }, { key: second!, takesData: true });
	}
	if (area === 'roles' && count === 1) {
		return tab === 'groups' ? open('Groups', {}) : open('Roles', {});
	}
	if (area === 'roles' && count === 2) {
		return open('Role', { handle: second! }, { key: second!, takesData: true });
	}
	if (area === 'roles' && second === 'groups' && count === 3) {
		return open('Group', { handle: third! }, { key: third! });
	}
	return undefined;
}
