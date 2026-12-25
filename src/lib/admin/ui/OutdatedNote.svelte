<script lang="ts">
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';

	/** Above a translated field whose origin changed. Everything here takes effect with the form. */
	interface Props {
		label: string;
		/** `English`. */
		originName: string;
		before: string;
		now: string;
		/** The person found the translation still right. */
		kept: boolean;
		readonly?: boolean;
		onkeep: (kept: boolean) => void;
		oninherit: () => void;
	}
	let {
		label,
		originName,
		before,
		now,
		kept,
		readonly = false,
		onkeep,
		oninherit,
	}: Props = $props();
</script>

{#if kept}
	<p class="flex flex-wrap items-center gap-2 text-muted-foreground">
		Counts as up to date after you save.
		<Button variant="ghost" size="sm" aria-label="Undo for {label}" onclick={() => onkeep(false)}>
			Undo
		</Button>
	</p>
{:else}
	<Alert variant="warning" title="{originName} changed">
		<dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
			{#each [['Previously', before], ['Now', now]] as [name, text] (name)}
				<dt>{name}</dt>
				<dd class="max-h-40 overflow-y-auto wrap-anywhere whitespace-pre-wrap">{text}</dd>
			{/each}
		</dl>
		{#if !readonly}
			<div class="mt-2 flex flex-wrap gap-2">
				<Button
					variant="outline"
					size="sm"
					aria-label="Keep translation of {label}"
					onclick={() => onkeep(true)}
				>
					Keep translation
				</Button>
				<Button
					variant="outline"
					size="sm"
					aria-label="Use {originName} for {label}"
					onclick={oninherit}
				>
					Use {originName}
				</Button>
			</div>
		{/if}
	</Alert>
{/if}
