<script lang="ts">
	import type { FormSettings } from '../../form-fields.ts';
	import type { Shortened } from '../../server/forms/forms-types.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** Before the form is saved: a shorter period deletes what is older. */
	interface Props {
		shortened: Shortened;
		settings: FormSettings;
		oncancel: () => void;
		onconfirm: (total: number) => void;
	}
	let { shortened, settings, oncancel, onconfirm }: Props = $props();

	const inbox = $derived(shortened.new?.older ? shortened.new : undefined);
	const spam = $derived(shortened.spam?.older ? shortened.spam : undefined);
	const total = $derived((inbox?.older ?? 0) + (spam?.older ?? 0));
	const months = $derived(count(settings.retention.submissions_months ?? 0, 'month'));
	const days = $derived(count(settings.retention.spam_days ?? 0, 'day'));
	const age = $derived(inbox && spam ? 'the new periods' : inbox ? months : days);
	const rows = $derived([
		...(inbox
			? [
					[`Older than ${months}`, inbox.older],
					['Kept', inbox.kept],
				]
			: []),
		...(spam
			? [
					[`Spam older than ${days}`, spam.older],
					['Spam kept', spam.kept],
				]
			: []),
	] as [string, number][]);
</script>

<Dialog
	bind:open={() => true, (open) => !open && oncancel()}
	title="Delete {count(total, inbox ? 'submission' : 'spam submission')}?"
	description="{total === 1
		? 'It is'
		: 'They are'} older than {age}. Deleted submissions cannot be restored."
	class="max-w-140"
>
	<dl class="[&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:border-b [&>div]:py-3">
		{#each rows as [label, amount] (label)}
			<div>
				<dt>{label}</dt>
				<dd class="text-muted-foreground">{amount}</dd>
			</div>
		{/each}
	</dl>
	{#snippet footer()}
		<Button variant="outline" onclick={oncancel}>Cancel</Button>
		<Button variant="destructive" onclick={() => onconfirm(total)}>Save and delete {total}</Button>
	{/snippet}
</Dialog>
