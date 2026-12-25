<script lang="ts" generics="Value extends string">
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		tabs: readonly { value: Value; label: string; href: string }[];
		current: string;
		/** On a line of their own, which scrolls. Without it they stand at the end of a line. */
		row?: boolean;
		/** Shows more in a tab than its label. */
		after?: Snippet<[Value]> | undefined;
	}

	let { label, tabs, current, row = false, after }: Props = $props();
</script>

<nav aria-label={label} class={['flex gap-1', row ? 'mb-5 overflow-x-auto' : 'ml-auto']}>
	{#each tabs as tab (tab.value)}
		<a
			href={tab.href}
			aria-current={tab.value === current ? 'page' : undefined}
			class={[
				'flex h-7 items-center border-b-2 border-transparent px-1.5 font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground',
				row && 'whitespace-nowrap',
			]}
		>
			{tab.label}
			{@render after?.(tab.value)}
		</a>
	{/each}
</nav>
