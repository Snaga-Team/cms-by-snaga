<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Link2, SquareArrowOutUpRight } from '@lucide/svelte';
	import type { Source } from '../../bindings.ts';
	import { showValue, type Names } from '../../merge.ts';
	import { isEmpty } from '../../is-empty.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { Sources } from './sources.svelte.ts';
	import Button from '../ui/Button.svelte';

	/** A property that takes its value from somewhere else, and the way there. */
	interface Props {
		/** `editor.<element>.<property>` in `handle`. */
		prop: Field;
		source: Source;
		sources: Sources;
		names: Names;
		/** Edits the own value: it is shown while the source has nothing. */
		fallback: Snippet<[Field]>;
		/** Edits the source in this form. Undefined: by a link, or not at all. */
		onsource: (() => void) | undefined;
		/** Undefined without the right. */
		onchange: (() => void) | undefined;
		onunbind: (() => void) | undefined;
	}
	let { prop, source, sources, names, fallback, onsource, onchange, onunbind }: Props = $props();

	const name = $derived(sources.nameOf(source));
	const isClosed = $derived(sources.isClosed(source));
	const found = $derived(sources.valueOf(source));
	const value = $derived(isEmpty(found) ? '' : showValue(found, names));
	const href = $derived(sources.hrefOf(source));
</script>

<section aria-label={prop.label} class="flex flex-col gap-3">
	<h3 class="font-medium">{prop.label}</h3>
	<p class="flex min-h-9 items-center gap-2 bg-muted px-3 font-medium">
		<Link2 class="size-4 shrink-0 text-brand-secondary" aria-hidden="true" />
		<span class="min-w-0 truncate">Bound to {name}</span>
	</p>
	{#if isClosed}
		<p class="text-muted-foreground">
			This source is closed to your role or no longer exists. Its value is not shown here.
		</p>
	{:else}
		{#if value}
			<p class="line-clamp-4 text-base font-semibold wrap-anywhere">{value}</p>
		{:else}
			<p class="text-muted-foreground">The source is empty now.</p>
		{/if}
		<p class="text-muted-foreground">Editing the source updates everything that is bound to it.</p>
	{/if}
	{@render fallback({
		...prop,
		label: 'Fallback',
		instructions: 'Shown while the source is empty.',
	})}
	<div class="flex flex-wrap gap-2">
		{#if onsource}
			<Button onclick={onsource}>Go to source</Button>
		{:else if href}
			<Button {href} target="_blank">
				Go to source
				<SquareArrowOutUpRight aria-hidden="true" />
			</Button>
		{/if}
		{#if onchange}<Button variant="outline" onclick={onchange}>Change source</Button>{/if}
		{#if onunbind}<Button variant="outline" onclick={onunbind}>Unbind</Button>{/if}
	</div>
</section>
