<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import type { StyleProperty } from '../../style-properties.ts';
	import { BASE, states, type Found } from '../../styles.ts';
	import { labelOfWidth, type Design } from './design.svelte.ts';
	import Button from '../ui/Button.svelte';

	/** Every place that has a value for it, the strongest first, and the way back to the next one. */
	interface Props {
		design: Design;
		/** Values that differ have a history of their own, so the list is about the first one. */
		properties: readonly StyleProperty[];
		isOwn: boolean;
		onreset: () => void;
	}
	let { design, properties, isOwn, onreset }: Props = $props();

	const history = $derived(design.sources(properties[0]!));
	const next = $derived(history.find((one) => !design.isHere(one)));
	const placeOf = ({ layer, breakpoint, state }: Found) =>
		[
			layer.label,
			!layer.isCode && breakpoint !== BASE && labelOfWidth(breakpoint),
			!layer.isCode && state !== 'default' && states.find(({ handle }) => handle === state)!.label,
		]
			.filter(Boolean)
			.join(' · ');
</script>

<ol class="flex flex-col gap-1">
	{#each history as found, index (index)}
		<li
			class={[
				'flex items-center justify-between gap-3 border px-2 py-1.5',
				index === 0 ? 'border-brand-secondary' : 'text-muted-foreground',
			]}
		>
			<span class="flex min-w-0 items-center gap-1.5">
				{placeOf(found)}
				{#if found.layer.isCode}
					<Lock class="size-3.5 shrink-0" aria-label="Set in the code of the site" />
				{/if}
			</span>
			<span class="truncate font-mono text-xs">{design.show(found.value) || '—'}</span>
		</li>
	{/each}
</ol>
{#if isOwn}
	<p class="mt-3 text-muted-foreground">
		{next && design.show(next.value)
			? `Reset returns it to ${design.show(next.value)}.`
			: 'Reset returns it to the code of the site.'}
	</p>
	{#if !design.readonly}
		<Button variant="outline" class="mt-3" onclick={onreset}>Reset property</Button>
	{/if}
{/if}
