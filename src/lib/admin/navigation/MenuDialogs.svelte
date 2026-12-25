<script lang="ts">
	import type { MenuItem } from '../../menu.ts';
	import { count } from '../format.ts';
	import type { MenuEditor } from './menu-editor.svelte.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import MenuItemDialog from './MenuItemDialog.svelte';

	/** One item of the menu, and the question before items go. */
	interface Props {
		menu: MenuEditor;
		/** Opens the item in another locale. Without it there is only the one of the page. */
		onlocale?: (item: MenuItem, locale: string) => Promise<void>;
	}
	let { menu, onlocale }: Props = $props();
	const { editing, details, removing, removed } = $derived(menu);
	const view = $derived(
		onlocale
			? details
			: { ...details, locales: details.locales.filter(({ locale }) => locale === menu.locale) },
	);
	const nested = $derived(removed.length - removing.length);
</script>

{#if editing}
	{#key editing}
		<MenuItemDialog
			findTarget={menu.target}
			onlearn={menu.learn}
			form={menu.form}
			{view}
			item={editing.item}
			isNew={editing.isNew}
			mayGroup={editing.depth + 2 <= details.maxDepth && !editing.item.items?.length}
			linkText={menu.describe(editing.item).link}
			focus={editing.focus}
			isFilled={(at) => menu.filledIn(at, editing!.item.id)}
			isOutdated={(at) => menu.outdatedIn(at, editing!.item.id)}
			onsubmit={menu.submit}
			oncancel={menu.cancel}
			onlocale={onlocale ?? (async () => {})}
		/>
	{/key}
{/if}
<AlertDialog
	bind:open={menu.confirming}
	destructive
	title={removing.length === 1
		? `Delete “${menu.labelOf(removing[0]!)}”?`
		: `Delete ${count(removing.length, 'item')}?`}
	description="{nested > 0
		? `${count(nested, 'nested item')} ${nested === 1 ? 'goes' : 'go'} too. `
		: ''}The site keeps showing them until you publish the change."
	confirm="Delete"
	onconfirm={menu.remove}
/>
