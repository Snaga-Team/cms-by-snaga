import {
	Blocks,
	ClipboardList,
	FileText,
	GitBranch,
	Globe,
	Images,
	Import,
	LayoutDashboard,
	LayoutTemplate,
	LibraryBig,
	ListTree,
	Puzzle,
	SearchCheck,
	Settings,
	Shield,
	Tags,
	Users,
	Wrench,
} from '@lucide/svelte';
import type { Section } from '../server/access/access.ts';

interface NavigationGroup {
	label?: string;
	/** An empty path is Dashboard. */
	items: {
		path: Section | '';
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
