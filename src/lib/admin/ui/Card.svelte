<script lang="ts" module>
	const paddings = { 0: '', 3: 'p-3', 4: 'p-4', 5: 'p-5', 6: 'p-6' };
</script>

<script lang="ts">
	import type { HTMLAttributes } from 'svelte/elements';

	type Props = HTMLAttributes<HTMLElement> & {
		as?: 'div' | 'section' | 'aside' | 'li' | 'form';
		novalidate?: boolean;
		padding?: keyof typeof paddings;
	};

	let { as = 'div', padding = 5, class: className, children, ...rest }: Props = $props();
</script>

<svelte:element
	this={as}
	{...rest}
	class={['border bg-card text-card-foreground', paddings[padding], className]}
>
	{@render children?.()}
</svelte:element>
