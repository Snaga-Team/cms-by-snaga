<script lang="ts">
	import { localeName, type DraftForm } from './draft-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';

	/** What is wrong with the draft, above its fields. */
	interface Props {
		form: DraftForm;
		/** Such as `page` or `global set`. */
		thing: string;
	}
	let { form, thing }: Props = $props();
	const { isTranslation, originName, locale, mayEdit, failure } = $derived(form);
</script>

<div class="[&>:last-child]:mb-6">
	{#if !mayEdit && !form.isHeld}
		<Alert variant="info">Your role allows viewing this {thing}, not editing it.</Alert>
	{:else if !form.stored.state}
		<Alert variant="info">
			There is no {localeName(locale)} version yet. The first save creates its draft.
			{#if isTranslation}Empty fields use {originName}.{/if}
		</Alert>
	{/if}
	{#if failure}
		<Alert title="Your changes are not saved">
			{#if failure.status === 401}
				<p>
					Your session has ended. <a
						class="underline"
						href="/admin/login"
						target="_blank"
						rel="opener"
					>
						Sign in in a new tab
					</a>, then save again here.
				</p>
			{:else if failure.status === 404}
				<p>This {thing} no longer exists. Copy your text before you leave.</p>
			{:else}
				<p>{failure.message}</p>
			{/if}
			{#if failure.errors.length === 0}
				<Button variant="outline" size="sm" class="mt-2" onclick={() => form.save()}>
					Save again
				</Button>
			{/if}
		</Alert>
	{/if}
</div>
