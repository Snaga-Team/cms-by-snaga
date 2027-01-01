<script lang="ts" module>
	const tones = { muted: 'text-muted-foreground', primary: 'text-primary-text', inherit: '' };

	interface CaptionStyle {
		/** Letters stand further apart. */
		tracked?: boolean;
		tone?: keyof typeof tones;
		/** Letters stay as they are written: a handle, a path, an email. */
		verbatim?: boolean;
	}

	/** For what cannot be a `Caption`: a button, a link, a row of cells. */
	export const captionClass = ({
		tracked = false,
		tone = 'muted',
		verbatim = false,
	}: CaptionStyle = {}) =>
		['font-mono text-xs', !verbatim && 'uppercase', tracked && 'tracking-wide', tones[tone]]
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

	let { as = 'p', tracked, tone, verbatim, class: className, children, ...rest }: Props = $props();
</script>

<svelte:element this={as} {...rest} class={[captionClass({ tracked, tone, verbatim }), className]}>
	{@render children?.()}
</svelte:element>
