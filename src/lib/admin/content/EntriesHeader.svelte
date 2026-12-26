<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import { PAGES, thingOf, thingsOf } from '../../admin-path.ts';
	import Button from '../ui/Button.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import NewEntry from './NewEntry.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';

	interface Props {
		collection: string;
		title: string;
		/** Undefined without the right to create. */
		createIn: string | undefined;
		route: string | undefined;
		/** The user can change settings of the collection. */
		mayManage: boolean;
		seesBlueprint: boolean;
	}
	let { collection, title, createIn, route, mayManage, seesBlueprint }: Props = $props();

	let creating = $state(false);
	let parent = $state('');

	/** `under` is the key of the parent page. */
	export function create(under = '') {
		parent = under;
		creating = true;
	}
	/** Back from there finds the list with its filters. */
	function openSettings() {
		const params = new URLSearchParams(page.url.search);
		params.set('view', 'settings');
		void goto(`?${params}`);
	}
	const place = $derived(
		collection === PAGES
			? { context: 'Content' }
			: { context: 'Collections', back: '/admin/collections' },
	);
</script>

<PageHeader {title} {...place}>
	<ActionsMenu
		label={collection === PAGES ? 'Section actions' : 'Collection actions'}
		variant="outline"
	>
		{#if mayManage}
			<MenuItem onSelect={openSettings}>Settings</MenuItem>
		{/if}
		{#if seesBlueprint}
			<MenuItem onSelect={() => void goto(`/admin/blueprints/collections/${collection}`)}>
				Blueprint
			</MenuItem>
		{/if}
		<MenuItem onSelect={() => void goto('?view=deleted')}>
			Deleted {thingsOf(collection)}
		</MenuItem>
	</ActionsMenu>
	{#if createIn}
		<Button onclick={() => create()}>
			<Plus aria-hidden="true" />
			New {thingOf(collection)}
		</Button>
	{/if}
</PageHeader>

{#if createIn}
	<NewEntry bind:open={creating} bind:parent {collection} locale={createIn} {route} />
{/if}
