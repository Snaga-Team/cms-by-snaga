<script lang="ts" module>
	/**
	 * Stretches a link or a button over the closest `relative` parent: a row or a card. Anything
	 * else to press there lies above it with `relative z-1`. `outset` draws the focus outline
	 * around the cover instead of inside it.
	 */
	export const coverClass = (outset: boolean) => [
		'after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-3',
		!outset && 'focus-visible:after:-outline-offset-3',
		'focus-visible:after:outline-ring/50',
	];
</script>

<script lang="ts">
	import type { HTMLAnchorAttributes } from 'svelte/elements';

	type Props = HTMLAnchorAttributes & { href: string; outset?: boolean };

	let { outset = false, class: className, children, ...rest }: Props = $props();
</script>

<a {...rest} class={[className, coverClass(outset)]}>{@render children?.()}</a>
