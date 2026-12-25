<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import Input from './Input.svelte';
	import Textarea from './Textarea.svelte';

	/**
	 * A text that has another one behind it. The control shows what the site shows, and only typing
	 * makes a text of its own.
	 */
	interface Props {
		id: string;
		/** Empty: the one behind is in use. */
		value: string;
		behind: string;
		isLong?: boolean;
		readonly?: boolean;
		lang?: string;
		/** For the short one. */
		class?: ClassValue;
		'aria-describedby'?: string | undefined;
		'aria-invalid'?: true | undefined;
	}
	let {
		value = $bindable(),
		behind,
		isLong = false,
		readonly = false,
		class: className,
		...control
	}: Props = $props();
	/** The person has removed the text and may type another one. */
	let isCleared = $state(false);
	const shown = $derived(value || (isCleared ? '' : behind));

	const shared = $derived({
		...control,
		readonly,
		onblur: () => (isCleared = false),
	});
	function set(next: unknown) {
		value = String(next ?? '');
		isCleared = value === '';
	}
</script>

{#if isLong}
	<Textarea {...shared} bind:value={() => shown, set} />
{:else}
	<Input {...shared} class={className} autocomplete="off" bind:value={() => shown, set} />
{/if}
