<script lang="ts">
	import { page } from '$app/state';
	import type { SignedInData } from '../server/handle.ts';
	import { navigation, sectionIn } from './navigation.ts';
	import CommandPalette from './search/CommandPalette.svelte';
	import Shell from './Shell.svelte';
	import Alert from './ui/Alert.svelte';
	import Lazy from './ui/Lazy.svelte';
	import PageHeader from './ui/PageHeader.svelte';
	import Toaster from './ui/Toaster.svelte';
	import { matchScreen, screens } from './routes.ts';

	let { data }: { data: SignedInData } = $props();

	// Plain values: the screen gets new props only when one of them changes.
	const path = $derived(data.path);
	const view = $derived(page.url.searchParams.get('view'));
	const locale = $derived(page.url.searchParams.get('locale'));
	const variant = $derived(page.url.searchParams.get('variant'));
	const field = $derived(page.url.searchParams.get('field'));
	const tab = $derived(page.url.searchParams.get('tab'));
	const me = $derived(data.user.id);
	const sections = $derived(data.sections.join());
	const match = $derived(
		matchScreen({
			path,
			view,
			locale,
			variant,
			field,
			tab,
			me,
			sections: sections.split(','),
		}),
	);

	const section = $derived(sectionIn(path));
	const group = $derived(navigation.find(({ items }) => items.some((i) => i.path === section)));
	const item = $derived(group?.items.find((i) => i.path === section));
	const later = $derived(match || path.includes('/') ? undefined : item?.later);
</script>

{#snippet screen(fullscreen: boolean)}
	{#key match?.key}
		<Lazy
			load={screens[match?.screen ?? 'NotFound']}
			props={{ ...(match?.takesData ? { data } : {}), ...(match?.props ?? { thing: 'Page' }) }}
			{fullscreen}
		/>
	{/key}
{/snippet}

{#if match?.bare}
	{@render screen(true)}
{:else}
	<Shell {data}>
		{#if item && later}
			<PageHeader title={item.label} context={group?.label ?? 'Overview'} />
			<Alert variant="info" title="{item.label} will be added later">{later}</Alert>
		{:else}
			{@render screen(false)}
		{/if}
	</Shell>
{/if}

<!-- The editors have no common header, but the search works there too. -->
<CommandPalette {data} />

<Toaster />
