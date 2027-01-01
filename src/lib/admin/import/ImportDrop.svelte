<script lang="ts">
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Button from '../ui/Button.svelte';

	/** A place to drop files for an import. The button does the same for the keyboard. */
	interface Props {
		label: string;
		/** What happens to the files now. Nothing can be dropped meanwhile. */
		busy: string;
		title: string;
		released: string;
		hint: string;
		button: string;
		accept: string;
		multiple?: boolean;
		onfiles: (files: File[]) => void;
	}
	let {
		label,
		busy,
		title,
		released,
		hint,
		button,
		accept,
		multiple = false,
		onfiles,
	}: Props = $props();

	let input = $state<HTMLInputElement>();
	let dragged = $state(false);

	function give(files: FileList | null | undefined) {
		if (!busy && files && files.length > 0) onfiles(multiple ? [...files] : [files[0]!]);
	}
</script>

<div
	role="group"
	aria-label={label}
	aria-busy={!!busy}
	class={[
		'flex flex-col items-center gap-3 border-dashed bg-secondary px-4 py-6 text-center hover:border-primary',
		dragged ? 'border-2 border-primary' : 'border border-input',
	]}
	ondragover={(event) => {
		event.preventDefault();
		dragged = true;
	}}
	ondragleave={(event) => {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragged = false;
	}}
	ondrop={(event) => {
		event.preventDefault();
		dragged = false;
		give(event.dataTransfer?.files);
	}}
>
	{#if busy}
		<LoaderCircle class="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
		<p role="status" class="max-w-full text-base font-medium break-words">{busy}</p>
	{:else}
		<p class="text-base font-medium">{dragged ? released : title}</p>
		<p>{hint}</p>
		<Button size="sm" onclick={() => input?.click()}>{button}</Button>
	{/if}
	<input
		bind:this={input}
		type="file"
		hidden
		{accept}
		{multiple}
		onchange={(event) => {
			give(event.currentTarget.files);
			// The same file can be chosen again after it was corrected.
			event.currentTarget.value = '';
		}}
	/>
</div>
