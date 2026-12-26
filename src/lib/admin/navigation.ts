import Blocks from '@lucide/svelte/icons/blocks';
import ClipboardList from '@lucide/svelte/icons/clipboard-list';
import Component from '@lucide/svelte/icons/component';
import FileText from '@lucide/svelte/icons/file-text';
import GitBranch from '@lucide/svelte/icons/git-branch';
import Globe from '@lucide/svelte/icons/globe';
import Images from '@lucide/svelte/icons/images';
import Import from '@lucide/svelte/icons/import';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import LayoutTemplate from '@lucide/svelte/icons/layout-template';
import LibraryBig from '@lucide/svelte/icons/library-big';
import ListTree from '@lucide/svelte/icons/list-tree';
import Palette from '@lucide/svelte/icons/palette';
import Puzzle from '@lucide/svelte/icons/puzzle';
import SearchCheck from '@lucide/svelte/icons/search-check';
import Settings from '@lucide/svelte/icons/settings';
import Shield from '@lucide/svelte/icons/shield';
import Tags from '@lucide/svelte/icons/tags';
import Users from '@lucide/svelte/icons/users';
import Wrench from '@lucide/svelte/icons/wrench';
import type { AdminSection } from '../server/admin-page.ts';

interface NavigationGroup {
	label?: string;
	/** An empty path is Dashboard. */
	items: {
		path: AdminSection | '';
		label: string;
		icon: typeof Settings;
		/** The section has no screen yet: what it will do. */
		later?: string;
	}[];
}

/** Shared sections are a tab of Templates, and the list of all entries is about collections. */
export const sectionIn = (path: string) => {
	const [first = ''] = path.split('/');
	return first === 'sections' ? 'templates' : first === 'entries' ? 'collections' : first;
};

export const navigation: NavigationGroup[] = [
	{ items: [{ path: '', label: 'Dashboard', icon: LayoutDashboard }] },
	{
		label: 'Content',
		items: [
			{ path: 'pages', label: 'Pages', icon: FileText },
			{ path: 'collections', label: 'Collections', icon: LibraryBig },
			{ path: 'taxonomies', label: 'Taxonomies', icon: Tags },
			{ path: 'assets', label: 'Assets', icon: Images },
			{ path: 'globals', label: 'Globals', icon: Globe },
			{ path: 'navigation', label: 'Navigation', icon: ListTree },
		],
	},
	{
		label: 'Structure',
		items: [
			{ path: 'templates', label: 'Templates', icon: LayoutTemplate },
			{ path: 'blueprints', label: 'Blueprints', icon: Blocks },
			{ path: 'components', label: 'Components', icon: Component },
			{ path: 'theme', label: 'Theme', icon: Palette },
		],
	},
	{
		label: 'Tools',
		items: [
			{ path: 'forms', label: 'Forms', icon: ClipboardList },
			{ path: 'git', label: 'Git', icon: GitBranch },
			{ path: 'seo', label: 'SEO', icon: SearchCheck },
			{
				path: 'import',
				label: 'Import',
				icon: Import,
				later:
					'This section will bring content from WordPress, Markdown and CSV files into this site.',
			},
			{
				path: 'addons',
				label: 'Addons',
				icon: Puzzle,
				later:
					'This section will show the addons of this site: extra widgets, fields and integrations.',
			},
			{ path: 'utilities', label: 'Utilities', icon: Wrench },
		],
	},
	{
		label: 'Users',
		items: [
			{ path: 'users', label: 'Users', icon: Users },
			{ path: 'roles', label: 'Roles & groups', icon: Shield },
		],
	},
	{ items: [{ path: 'settings', label: 'Settings', icon: Settings }] },
];
