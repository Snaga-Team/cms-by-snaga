<script lang="ts">
	import type { Snippet } from 'svelte';
	import Caption from '../ui/Caption.svelte';
	import Logo from '../ui/Logo.svelte';

	interface Props {
		step: string;
		section: string;
		label: string;
		heading: string;
		/** The side of the drawing. */
		decoratedRight?: boolean;
		/** The card below the heading. */
		children: Snippet;
	}
	let { step, section, label, heading, decoratedRight = true, children }: Props = $props();
</script>

<svelte:head><title>{section} · Snaga CMS</title></svelte:head>

{#snippet cross(position: string)}
	<span class={['absolute hidden size-1 bg-tech-mark lg:block', position]}></span>
{/snippet}

{#snippet side(decorated: boolean)}
	<div class="relative hidden overflow-hidden lg:block" aria-hidden="true">
		{#if decorated}
			<div class={['absolute top-1/2 h-65 w-40', decoratedRight ? 'left-0' : 'right-0']}>
				<div
					class="h-25 bg-[radial-gradient(var(--tech-dots)_1px,transparent_1px)] bg-size-[8px_8px]"
				></div>
				<div
					class={['absolute top-30 size-5 bg-primary', decoratedRight ? 'right-5' : 'left-5']}
				></div>
				<div
					class={['absolute top-35 size-30 bg-muted', decoratedRight ? 'left-0' : 'right-0']}
				></div>
			</div>
		{/if}
	</div>
{/snippet}

<div
	class="grid min-h-dvh grid-rows-[5rem_1fr_5rem] bg-page font-sans text-sm text-foreground lg:grid-cols-[minmax(10rem,1fr)_minmax(0,100rem)_minmax(10rem,1fr)]"
>
	<header
		class="border-b border-tech-line lg:col-span-3 lg:grid lg:grid-cols-subgrid *:lg:col-start-2"
	>
		<div
			class="grid h-full grid-cols-2 items-center border-tech-line px-6 font-mono text-xs tracking-wide text-muted-foreground uppercase sm:grid-cols-3 lg:border-x lg:px-10"
		>
			<span class="text-foreground normal-case"><Logo /></span>
			<span class="hidden text-center sm:block">{location.host}/admin</span>
			<span class="text-right">{step} / {section}</span>
		</div>
	</header>

	{@render side(!decoratedRight)}
	<main class="relative flex justify-center border-tech-line px-4 py-10 lg:border-x">
		<div
			aria-hidden="true"
			class={[
				'absolute inset-x-0 h-1/2 from-muted to-transparent',
				decoratedRight ? 'top-0 bg-linear-to-b' : 'bottom-0 bg-linear-to-t',
			]}
		></div>
		{@render cross('-top-0.5 -left-0.5')}
		{@render cross('-top-0.5 -right-0.5')}
		{@render cross('-bottom-0.5 -left-0.5')}
		{@render cross('-right-0.5 -bottom-0.5')}

		<div class="relative my-auto w-full max-w-110">
			<Caption tracked>
				{step} — {label}
			</Caption>
			<h1 class="mt-1 mb-5 font-display text-4xl font-semibold tracking-[-0.01em] sm:text-5xl">
				{heading}
			</h1>
			{@render children()}
		</div>
	</main>
	{@render side(decoratedRight)}

	<footer
		class="border-t border-tech-line lg:col-span-3 lg:grid lg:grid-cols-subgrid *:lg:col-start-2"
	>
		<p
			class="flex h-full items-center border-tech-line px-6 font-mono text-xs tracking-wide text-muted-foreground uppercase lg:border-x lg:px-10"
		>
			Self-hosted
		</p>
	</footer>
</div>
