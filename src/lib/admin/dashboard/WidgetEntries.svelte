<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { adminPath } from '../../admin-path.ts';
	import type { AllRow } from '../../server/dashboard/all-entries-types.ts';
	import { formatAgo } from '../format.ts';
	import Badge from '../ui/Badge.svelte';
	import { captionClass } from '../ui/Caption.svelte';

	/** `brief`: only the title and the state. */
	let { rows, label, brief = false }: { rows: AllRow[]; label: string; brief?: boolean } = $props();
	const states = {
		draft: 'Draft',
		published: 'Published',
		'unpublished-changes': 'Changes',
	};
	const mono = captionClass();
</script>

<ul aria-label={label} class="@container">
	{#each rows as row (`${row.collection}/${row.key}`)}
		<li class="border-b last:border-b-0">
			<a
				href="/admin/{adminPath(row.collection, row.key)}?locale={row.locale}"
				class="flex h-10 items-center gap-3 font-medium hover:bg-secondary"
			>
				<span class="min-w-0 flex-1 truncate">{row.title}</span>
				{#if brief}
					<span class={mono}>{states[row.status]}</span>
				{:else}
					<span class={[mono, 'w-24 truncate @max-xl:hidden']}>{row.collectionTitle}</span>
					<span class="w-20">
						<Badge class={row.status === 'draft' ? 'border-secondary bg-secondary' : ''}>
							{states[row.status]}
						</Badge>
					</span>
					<span class="w-24 truncate font-normal @max-xl:hidden">{row.author ?? '—'}</span>
					<span class={[mono, 'w-24 text-right']}>{formatAgo(row.updated)}</span>
				{/if}
				<ArrowRight class="mr-1 size-4 shrink-0" aria-hidden="true" />
			</a>
		</li>
	{/each}
</ul>
