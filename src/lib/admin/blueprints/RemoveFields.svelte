<script lang="ts">
	import { labelOf } from '../../blueprint-draft.ts';
	import { infoOf } from '../../field-types.ts';
	import type { Card } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** Fields with stored values leave the form. */
	interface Props {
		open: boolean;
		builder: Builder;
		cards: Card[];
		onremove: () => void;
	}
	let { open = $bindable(), builder, cards, onremove }: Props = $props();
	const isOne = $derived(cards.length === 1);
	let removed = false;
</script>

<Dialog
	bind:open
	title={isOne ? 'Remove field' : `Remove ${count(cards.length, 'field')}`}
	onCloseAutoFocus={(event) => {
		if (!removed) return;
		event.preventDefault();
		document.getElementById('canvas')?.focus();
	}}
>
	<div class="flex flex-col gap-4">
		<ul class="flex flex-col gap-1">
			{#each cards as card (card.key)}
				<li class="flex min-h-7 items-center justify-between gap-4">
					<span class="min-w-0 truncate">
						{labelOf(card.field)} · {infoOf(card.field.type)?.label ?? card.field.type}
					</span>
					<span class="text-xs text-muted-foreground">{builder.amount(builder.usesOf(card))}</span>
				</li>
			{/each}
		</ul>
		<Alert variant="success">
			Stored values will remain available. They stay in the files, and Unused fields can bring {isOne
				? 'the field'
				: 'the fields'} back.
		</Alert>
		<p class="text-muted-foreground">
			Forms and the site stop using {isOne ? 'it' : 'them'} after Save.
		</p>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			variant="destructive"
			onclick={() => {
				removed = true;
				onremove();
				open = false;
			}}
		>
			{isOne ? 'Remove field' : 'Remove fields'}
		</Button>
	{/snippet}
</Dialog>
