<script lang="ts">
	import Switch from '../../ui/Switch.svelte';

	/** A setting that is on or off. */
	interface Props {
		name: string;
		label: string;
		checked: boolean;
		error: string | undefined;
		readonly: boolean;
		onchange: (on: boolean) => void;
	}
	let { name, label, checked, error, readonly, onchange }: Props = $props();
</script>

<div>
	<div class="flex min-h-6 items-center justify-between gap-4">
		<label for="setting-{name}">{label}</label>
		<Switch
			id="setting-{name}"
			bind:checked={() => checked, onchange}
			disabled={readonly}
			aria-describedby={error ? `setting-${name}-note` : undefined}
		/>
	</div>
	{#if error}
		<p id="setting-{name}-note" class="mt-1 text-danger-text">{error}</p>
	{/if}
</div>
