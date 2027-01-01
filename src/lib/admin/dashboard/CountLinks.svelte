<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import type { CountLink } from '../../server/dashboard/dashboard-types.ts';
	import Caption from '../ui/Caption.svelte';

	let { rows, label }: { rows: CountLink[]; label: string } = $props();
	const tones = { danger: 'text-danger-text', warning: 'text-warning-text' };
</script>

<ul aria-label={label}>
	{#each rows as { label, count, href, tone } (href)}
		<li class="border-b">
			<a {href} class="flex h-10 items-center gap-2 font-medium hover:bg-secondary">
				<span class="min-w-0 flex-1 truncate">{label}</span>
				<Caption verbatim as="span" tone={tone ? 'inherit' : 'muted'} class={tone && tones[tone]}>
					{count}
				</Caption>
				<ArrowRight class="mr-1 size-4 shrink-0" aria-hidden="true" />
			</a>
		</li>
	{/each}
</ul>
