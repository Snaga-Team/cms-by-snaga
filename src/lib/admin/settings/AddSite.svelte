<script lang="ts">
	import { siteName } from '../access/roles.ts';
	import { languages } from './languages.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/** Adds a language to the draft of the settings. */
	interface Props {
		open: boolean;
		taken: string[];
		deleted: { locale: string }[];
		onadd: (locale: string) => void;
	}
	let { open = $bindable(), taken, deleted, onadd }: Props = $props();
	const options = $derived(
		languages
			.filter((locale) => !taken.includes(locale))
			.map((value) => ({ value, label: `${siteName(value)} · ${value}` })),
	);
	let locale = $state('');
	const returns = $derived(deleted.some((site) => site.locale === locale));
</script>

<Dialog bind:open title="Add site" description="Every site is one language of the project.">
	<Field
		id="new-site-locale"
		label="Locale"
		hint={returns ? 'This language was deleted. Its translations come back.' : undefined}
	>
		{#snippet children(control)}
			<Select {...control} class="w-full" bind:value={locale} {options} />
		{/snippet}
	</Field>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			disabled={!locale}
			onclick={() => {
				onadd(locale);
				open = false;
			}}
		>
			Add site
		</Button>
	{/snippet}
</Dialog>
