<script lang="ts" module>
	const tones = { muted: 'text-muted-foreground', primary: 'text-primary-text', inherit: '' };

	interface CaptionStyle {
		/** Letters stand further apart. */
		tracked?: boolean;
		tone?: keyof typeof tones;
	}

	/** For what cannot be a `Caption`: a button, a link, a row of cells. */
	export const captionClass = ({ tracked = false, tone = 'muted' }: CaptionStyle = {}) =>
		['font-mono text-xs uppercase', tracked && 'tracking-wide', tones[tone]]
			.filter(Boolean)
			.join(' ');
</script>

<script lang="ts">
	import type { HTMLAttributes } from 'svelte/elements';

	type Props = HTMLAttributes<HTMLElement> &
		CaptionStyle & {
			as?: 'p' | 'h2' | 'h3' | 'dt' | 'span' | 'div' | 'td' | 'th';
			/** Of a cell. */
			colspan?: number | string;
			scope?: 'rowgroup';
		};

	let { as = 'p', tracked, tone, class: className, children, ...rest }: Props = $props();
</script>

<svelte:element this={as} {...rest} class={[captionClass({ tracked, tone }), className]}>
	{@render children?.()}
</svelte:element>
