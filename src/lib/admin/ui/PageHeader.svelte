<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import type { Snippet } from 'svelte';
	import { captionClass } from './Caption.svelte';

	interface Props {
		title: string;
		context?: string;
		/** Turns the context into a link back. */
		back?: string;
		/** The same for a view without an address of its own. */
		onback?: () => void;
		/** A short line under the title. */
		note?: string | undefined;
		/** Something to press in the same line. */
		aside?: Snippet | undefined;
		/** Actions on the right, the main one last. */
		children?: Snippet;
	}

	let { title, context, back, onback, note, aside, children }: Props = $props();
	const contextClass = captionClass({ tracked: true });
</script>

<svelte:head><title>{title} · Snaga CMS</title></svelte:head>

<div class="mb-8 flex flex-wrap items-end justify-between gap-4">
	<div class="min-w-0">
		{#if context && back}
			<a href={back} class={[contextClass, 'inline-flex items-center gap-2 hover:text-foreground']}>
				<ArrowLeft class="size-4" aria-hidden="true" />
				{context}
			</a>
		{:else if context && onback}
			<button
				type="button"
				onclick={onback}
				class={[
					contextClass,
					'inline-flex cursor-pointer items-center gap-2 hover:text-foreground',
				]}
			>
				<ArrowLeft class="size-4" aria-hidden="true" />
				{context}
			</button>
		{:else if context}
			<p class={contextClass}>{context}</p>
		{/if}
		<h1 class="mt-1.5 font-display text-4xl font-semibold tracking-[-0.02em] wrap-anywhere">
			{title}
		</h1>
		{#if note || aside}
			<div class="mt-1 flex flex-wrap items-center gap-x-2 text-muted-foreground">
				{#if note}<p role="status">{note}</p>{/if}
				{@render aside?.()}
			</div>
		{/if}
	</div>
	{#if children}<div class="flex flex-wrap gap-2">{@render children()}</div>{/if}
</div>
