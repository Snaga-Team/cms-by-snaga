<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { widgets, type WidgetType } from '../../widgets.ts';
	import Button from '../ui/Button.svelte';
	import { captionClass } from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import SearchInput from '../ui/SearchInput.svelte';

	interface Props {
		available: readonly WidgetType[];
		added: readonly WidgetType[];
		onadd: (type: WidgetType) => void;
	}
	let { available, added, onadd }: Props = $props();

	let search = $state('');
	const found = $derived(
		available.filter((type) =>
			widgets[type].title.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const mono = captionClass({ tracked: true });
</script>

<Card as="aside" padding={0} aria-labelledby="library-title">
	<div class="border-b p-4">
		<div class="mb-3 flex items-center justify-between">
			<h2 id="library-title" class="text-base font-semibold">Widget library</h2>
			<span class={mono}>Core</span>
		</div>
		<SearchInput
			id="library-search"
			bind:value={search}
			placeholder="Search widgets…"
			aria-label="Search widgets"
		/>
	</div>
	<ul aria-label="Widgets" class="py-1.5">
		{#each found as type (type)}
			<li class="flex h-13 items-center justify-between gap-2 px-4">
				<div class="min-w-0">
					<p class="truncate font-medium">{widgets[type].title}</p>
					<p class={mono}>Core</p>
				</div>
				{#if added.includes(type)}
					<span class={mono}>Added</span>
				{:else}
					<Button
						variant="outline"
						size="sm"
						aria-label="Add {widgets[type].title}"
						onclick={() => onadd(type)}
					>
						<Plus aria-hidden="true" />
						Add
					</Button>
				{/if}
			</li>
		{:else}
			<li class="px-4 py-3 text-muted-foreground">No widgets with this name</li>
		{/each}
	</ul>
</Card>
