<script lang="ts">
	import { presenceHere } from './presence.svelte.ts';
	import type { ClassValue } from 'svelte/elements';
	import Face from '../ui/Face.svelte';

	/** Who else has chosen this very thing, or something inside it. */
	interface Props {
		path: string;
		isDeep?: boolean;
		class?: ClassValue;
	}
	let { path, isDeep = false, class: className }: Props = $props();
	const presence = presenceHere();
	const people = $derived(presence?.at(path, isDeep) ?? []);
	const names = $derived([...new Set(people.map(({ name }) => name))].join(', '));
</script>

{#if people.length > 0}
	<span class={['flex shrink-0 gap-0.5', className]} data-people>
		{#each people.slice(0, 3) as person (person.client)}
			<Face {person} size="size-5" title="{person.name} is here" />
		{/each}
		<span class="sr-only">Also here: {names}</span>
	</span>
{/if}
