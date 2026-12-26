<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import type { ComponentProps } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import Input from './Input.svelte';

	/** A search field with its icon. `class` goes to the box around both. */
	type Props = Omit<ComponentProps<typeof Input>, 'class' | 'type'> & { class?: ClassValue };

	let { value = $bindable(), class: className, ...rest }: Props = $props();
</script>

<div class={['relative', className]}>
	<Search
		class="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground"
		aria-hidden="true"
	/>
	<Input type="search" bind:value class="pl-8!" {...rest} />
</div>
