<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { SIDEBAR } from '../../field-types.ts';
	import Card from '../ui/Card.svelte';
	import DraftSections from './DraftSections.svelte';

	/** Fields that stay beside the form whatever tab is open. */
	let { form, ...rest }: Omit<ComponentProps<typeof DraftSections>, 'tab'> = $props();
	const tab = $derived(form.openTabs.find(({ handle }) => handle === SIDEBAR));
</script>

{#if tab}
	<Card as="section" padding={4} aria-label={tab.label}>
		<DraftSections {form} {tab} {...rest} />
	</Card>
{/if}
