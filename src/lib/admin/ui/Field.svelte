<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import Label from './Label.svelte';

	interface ControlAttributes {
		id: string;
		'aria-describedby': string | undefined;
		'aria-invalid': true | undefined;
	}
	interface Props {
		id: string;
		label: string;
		hint?: string;
		error?: string;
		required?: boolean;
		/** A state of the field, next to its label. */
		mark?: { text: string; tone: 'muted' | 'warning' } | undefined;
		class?: ClassValue;
		/** Spread the attributes on the control: they link it to the label and the messages. */
		children: Snippet<[ControlAttributes]>;
	}

	let { id, label, hint, error, required, mark, class: className, children }: Props = $props();

	const describedBy = $derived(
		[mark && `${id}-mark`, error ? `${id}-error` : hint && `${id}-hint`]
			.filter(Boolean)
			.join(' ') || undefined,
	);
</script>

<div class={['flex flex-col gap-2', className]}>
	<div class="flex items-center gap-2">
		<Label for={id}>{label}{required ? ' *' : ''}</Label>
		{#if mark}
			<span
				id="{id}-mark"
				class={[
					'px-1.5 text-xs',
					mark.tone === 'warning'
						? 'bg-warning-subtle text-warning-subtle-foreground'
						: 'bg-secondary text-muted-foreground',
				]}
			>
				{mark.text}
			</span>
		{/if}
	</div>
	{@render children({
		id,
		'aria-describedby': describedBy,
		'aria-invalid': error ? true : undefined,
	})}
	{#if error}
		<p id="{id}-error" class="text-danger-text">{error}</p>
	{:else if hint}
		<p id="{id}-hint" class="text-muted-foreground">{hint}</p>
	{/if}
</div>
