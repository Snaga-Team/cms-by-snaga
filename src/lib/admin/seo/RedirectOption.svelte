<script lang="ts">
	import Checkbox from '../ui/Checkbox.svelte';
	import Label from '../ui/Label.svelte';

	/** Offers redirects from the addresses that a change takes away. */
	interface Props {
		checked: boolean;
		id: string;
		label?: string;
		/** Under the label. */
		note?: string;
		disabled?: boolean;
	}
	let {
		checked = $bindable(),
		id,
		label = 'Redirect the old addresses to the new ones',
		note = '301 · Links that are already out there keep working.',
		disabled,
	}: Props = $props();
</script>

<div class="flex gap-2">
	<Checkbox {id} bind:checked {disabled} aria-describedby="{id}-note" class="mt-0.5" />
	<div class="min-w-0">
		<Label for={id}>{label}</Label>
		<p id="{id}-note" class="wrap-anywhere text-muted-foreground">{note}</p>
	</div>
</div>
