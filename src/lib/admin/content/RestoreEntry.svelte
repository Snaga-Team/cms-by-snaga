<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { PAGES, thingOf } from '../../admin-path.ts';
	import type { TakenAddress } from '../../server/content/deleted.ts';
	import { api } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	interface Target {
		key: string;
		title: string;
	}
	interface Props {
		collection: string;
		onrestored: (key: string) => void;
	}
	let { collection, onrestored }: Props = $props();

	let target = $state.raw<Target>({ key: '', title: '' });
	/** Addresses that something else uses now. */
	let taken = $state.raw<TakenAddress[]>([]);
	let slugs = $state<Record<string, string>>({});
	let errors = $state.raw<Record<string, string>>({});
	let message = $state('');
	let choosing = $state(false);
	let busy = $state(false);

	export async function restore(entry: Target) {
		if (busy) return;
		target = entry;
		slugs = {};
		taken = [];
		await send();
	}

	async function send(event?: SubmitEvent) {
		event?.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = {};
		const path = `collections/${collection}/deleted/${target.key}/restore`;
		const result = await api('POST', path, { slugs: $state.snapshot(slugs) });
		busy = false;
		if (result.ok) {
			choosing = false;
			toast.success(`${collection === PAGES ? 'Page' : 'Entry'} restored as a draft`);
			onrestored(target.key);
			return;
		}
		const details = result.details as { taken?: TakenAddress[] } | undefined;
		if (details?.taken) {
			// Another translation can turn out to be taken after the first ones got new addresses.
			const known = taken.filter(({ locale }) => !details.taken!.some((t) => t.locale === locale));
			errors = Object.fromEntries(
				details.taken.map(({ locale, address }) => [
					locale,
					`${decodeURI(address)} is already used`,
				]),
			);
			for (const { locale, slug } of details.taken) slugs[locale] = slug;
			taken = [...known, ...details.taken];
			choosing = true;
		} else if (result.errors.length > 0) {
			errors = Object.fromEntries(
				result.errors.map(({ handle, message }) => [handle.replace('slug.', ''), message]),
			);
		} else if (choosing) {
			message = result.message;
		} else {
			toast.error(`The ${thingOf(collection)} was not restored`, { description: result.message });
		}
		const [first] = Object.keys(errors);
		if (first && event) document.getElementById(`slug-${first}`)?.focus();
	}
</script>

<Dialog
	bind:open={choosing}
	title="Choose another address"
	description="The address of “{target.title}” is used by something else now."
>
	<form id="restore-form" class="flex flex-col gap-6" onsubmit={send} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		{#each taken as { locale } (locale)}
			<Field id="slug-{locale}" label="Slug · {locale.toUpperCase()}" error={errors[locale]}>
				{#snippet children(control)}
					<Input {...control} bind:value={slugs[locale]} />
				{/snippet}
			</Field>
		{/each}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (choosing = false)}>Cancel</Button>
		<Button type="submit" form="restore-form" disabled={busy}>Restore {thingOf(collection)}</Button>
	{/snippet}
</Dialog>
