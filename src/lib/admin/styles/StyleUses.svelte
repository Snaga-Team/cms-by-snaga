<script lang="ts">
	import type { StyleUsage } from '../../server/styles/style-impact.ts';
	import { count } from '../format.ts';
	import SectionPages from '../templates/SectionPages.svelte';

	/** Where a class, a base or a variable is. */
	let { usage }: { usage: StyleUsage } = $props();
	const holders = $derived([
		...usage.templates.map((one) => ({ ...one, source: 'Template' })),
		...usage.sections.map((one) => ({ ...one, source: 'Shared section' })),
	]);
	const isUsed = $derived(usage.elements + usage.styles.length + usage.hidden > 0);
</script>

{#if usage.styles.length > 0}
	<p>
		{count(usage.styles.length, 'shared style')}
		{usage.styles.length === 1 ? 'has' : 'have'} it: {usage.styles.join(', ')}.
	</p>
{/if}
<SectionPages pages={usage.pages} templates={holders} hidden={usage.hidden} />
{#if !isUsed}<p class="text-muted-foreground">Nothing that is saved uses it yet.</p>{/if}
