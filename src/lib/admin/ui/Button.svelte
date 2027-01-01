<script lang="ts" module>
	const variants = {
		primary:
			'border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover',
		destructive:
			'border-destructive bg-destructive text-destructive-foreground hover:border-destructive-hover hover:bg-destructive-hover',
		outline: 'border-border bg-background hover:bg-muted',
		ghost: 'border-transparent hover:bg-muted',
	};
	const sizes = {
		sm: 'h-7 gap-1.5 px-2 text-xs',
		md: 'h-8 gap-2 px-2.5 text-sm',
		lg: 'h-9 gap-2 px-3 text-sm',
		icon: 'size-8 text-sm',
		'icon-sm': 'size-7 text-sm',
	};
</script>

<script lang="ts">
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Props = Omit<HTMLButtonAttributes, 'type'> &
		Pick<HTMLAnchorAttributes, 'href' | 'target' | 'download'> & {
			type?: 'button' | 'submit';
			variant?: keyof typeof variants;
			size?: keyof typeof sizes;
			ref?: HTMLElement | null;
		};

	let {
		variant = 'primary',
		size = 'md',
		type = 'button',
		href,
		ref = $bindable(null),
		class: className,
		children,
		...rest
	}: Props = $props();
</script>

<!-- One element for links and buttons, so both always look the same. -->
<svelte:element
	this={href === undefined ? 'button' : 'a'}
	bind:this={ref}
	{href}
	type={href === undefined ? type : undefined}
	class={[
		'inline-flex shrink-0 cursor-pointer items-center justify-center border font-medium whitespace-nowrap',
		'disabled:pointer-events-none disabled:opacity-50',
		'[&_svg]:size-4 [&_svg]:shrink-0',
		variants[variant],
		sizes[size],
		className,
	]}
	{...rest as object}
>
	{@render children?.()}
</svelte:element>
