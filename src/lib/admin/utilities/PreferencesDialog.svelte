<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { Preferences } from '../../server/utilities/preferences.ts';
	import { preferences, savePreferences } from './preferences.svelte.ts';
	import { showTheme } from './preferences.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';

	/** Mounted while it is open. The theme is tried on at once and kept only by Save. */
	let { name, onclose }: { name: string; onclose: () => void } = $props();

	let open = $state(true);
	let draft = $state<Preferences>({ ...preferences() });
	let message = $state('');
	let busy = $state(false);

	function change(next: Partial<Preferences>) {
		Object.assign(draft, next);
		showTheme(draft.theme);
	}
	function cancel() {
		showTheme(preferences().theme);
		open = false;
	}
	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = (await savePreferences({ ...draft })) ?? '';
		busy = false;
		if (message) {
			// Still trying it on.
			if (open) showTheme(draft.theme);
			return;
		}
		open = false;
		toast.success('Preferences saved');
	}
	const themes = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' },
	];
</script>

<Dialog
	bind:open={() => open, (next) => (next ? undefined : cancel())}
	title="Preferences"
	description="{name} · These settings follow your account."
	focus="preferences-theme"
	onCloseAutoFocus={(event) => {
		event.preventDefault();
		document.getElementById('account-menu')?.focus();
		onclose();
	}}
>
	<form id="preferences-form" class="flex flex-col gap-4" onsubmit={save}>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="preferences-theme" label="Theme">
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					bind:value={
						() => draft.theme, (theme) => change({ theme: theme as Preferences['theme'] })
					}
					options={themes}
				/>
			{/snippet}
		</Field>
		<label class="flex items-center gap-3">
			<Switch bind:checked={() => draft.cursors, (cursors) => change({ cursors })} />
			Show collaborator cursors
		</label>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => change({ theme: 'system', cursors: true })}>
			Reset
		</Button>
		<Button variant="outline" onclick={cancel}>Cancel</Button>
		<Button type="submit" form="preferences-form" disabled={busy}>Save preferences</Button>
	{/snippet}
</Dialog>
