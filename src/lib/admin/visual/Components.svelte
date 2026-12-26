<script lang="ts">
	import type { ComponentList } from '../../server/visual/demo-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import SearchInput from '../ui/SearchInput.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import ElementIcon from './ElementIcon.svelte';
	import { iconOf } from './elements.ts';

	/** What pages are made of: components of the site and those of the CMS. */
	let result = $state.raw<ApiResult<ComponentList>>();
	async function load() {
		result = undefined;
		result = await api('GET', 'components');
	}
	$effect(() => void load());

	let search = $state('');
	const wanted = $derived(search.trim().toLowerCase());
	const found = $derived(
		(result?.ok ? result.data.components : []).filter(({ label, handle, description = '' }) =>
			`${label}\n${handle}\n${description}`.toLowerCase().includes(wanted),
		),
	);
	const groups = $derived([...new Set(found.map(({ group }) => group))]);
</script>

<PageHeader title="Components" context="Structure" />

{#if result && !result.ok}
	<Card padding={0}>
		<TableState title="Unable to load the components" message={result.message} onretry={load} />
	</Card>
{:else if !result}
	<div class="flex flex-col gap-3" role="status" aria-label="Loading the components">
		{#each { length: 4 }, index (index)}<Skeleton class="h-16" />{/each}
	</div>
{:else}
	<SearchInput
		class="mb-6 max-w-104"
		aria-label="Search components"
		placeholder="Search components…"
		bind:value={search}
	/>
	{#each groups as group (group)}
		<section class="mb-8" aria-label={group}>
			<Caption as="h2" tracked class="mb-3">{group}</Caption>
			<ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each found.filter((one) => one.group === group) as one (one.handle)}
					<Card as="li" padding={4} class="relative flex items-start gap-3 hover:bg-accent">
						<span class="flex size-9 shrink-0 items-center justify-center bg-secondary">
							<ElementIcon look={{ icon: iconOf(one.handle), svg: one.icon }} class="size-4.5" />
						</span>
						<div class="min-w-0">
							<RowLink
								href="/admin/components/{one.handle}"
								class="font-medium wrap-anywhere"
								outset
							>
								{one.label}
							</RowLink>
							{#if one.description}
								<p class="line-clamp-2 text-muted-foreground">{one.description}</p>
							{:else}
								<p class="font-mono text-xs text-muted-foreground">{one.handle}</p>
							{/if}
						</div>
					</Card>
				{/each}
			</ul>
		</section>
	{:else}
		<Card padding={0}>
			<Empty title="No components found" text="Try another word." />
		</Card>
	{/each}
{/if}
