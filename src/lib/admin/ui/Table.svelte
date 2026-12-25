<script lang="ts">
	import type { Snippet } from 'svelte';
	import Card from './Card.svelte';
	import Corners from './Corners.svelte';

	interface Props {
		label: string;
		busy?: boolean;
		/** Inside a card: without the corner marks. */
		plain?: boolean;
		/** Low rows without a second line. */
		dense?: boolean;
		head: Snippet;
		/** Rows of the table. */
		children?: Snippet;
		/** Replaces the rows: nothing found, or an error. The header stays. */
		state?: Snippet;
		footer?: Snippet;
	}

	let { label, busy = false, plain, dense, head, children, state, footer }: Props = $props();
</script>

<Card padding={0} class="relative">
	<!-- `relative` keeps screen reader texts inside the scrolled box. -->
	<div class="relative overflow-x-auto">
		<table
			aria-label={label}
			aria-busy={busy}
			class={[
				'w-full text-left [&_td]:px-2 [&_td]:whitespace-nowrap [&_th]:px-2 [&_th]:whitespace-nowrap',
				'[&_tbody_th]:font-medium [&_thead_th]:h-10 [&_thead_th]:font-mono [&_thead_th]:text-xs [&_thead_th]:font-normal [&_thead_th]:tracking-wide [&_thead_th]:text-muted-foreground [&_thead_th]:uppercase',
				dense ? '[&_td]:h-8' : plain ? '[&_td]:h-12' : '[&_td]:h-13.5',
			]}
		>
			<thead><tr>{@render head()}</tr></thead>
			<tbody class="[&_tr]:border-t">{@render children?.()}</tbody>
		</table>
	</div>
	{#if state}<div class="border-t">{@render state()}</div>{/if}
	{#if footer}
		<div class="flex min-h-12 flex-wrap items-center justify-between gap-4 border-t px-2 py-2">
			{@render footer()}
		</div>
	{/if}
	{#if !plain}<Corners />{/if}
</Card>
