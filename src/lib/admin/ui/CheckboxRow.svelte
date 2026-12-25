<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import Checkbox from './Checkbox.svelte';

	/** A checkbox and its words: a press on either ticks it. `class` goes to the row. */
	type Props = Omit<ComponentProps<typeof Checkbox>, 'class'> & {
		class?: ClassValue;
		children: Snippet;
	};

	let { checked = $bindable(false), class: className, children, ...rest }: Props = $props();
</script>

<label class={['flex cursor-pointer items-center gap-2', className]}>
	<Checkbox bind:checked {...rest} />
	{@render children()}
</label>
