<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { TaxonomyRow } from '../../server/taxonomies/taxonomies-types.ts';
	import type { Uses } from '../../server/assets/uses.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import { restoreThing } from '../restore-things.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	import SubstitutePage from '../content/SubstitutePage.svelte';

	let { ondeleted }: { ondeleted: () => void } = $props();

	let open = $state(false);
	let taxonomy = $state.raw<TaxonomyRow>();
	let result = $state.raw<ApiResult<Uses>>();
	let typed = $state('');
	let redirectTo = $state('');
	let message = $state('');
	let busy = $state(false);

	const view = $derived(result?.ok ? result.data : undefined);
	const matches = $derived(typed.trim() === taxonomy?.handle);
	const places = $derived(new Intl.ListFormat('en').format(taxonomy?.collections ?? []));

	export function ask(target: TaxonomyRow) {
		taxonomy = target;
		typed = '';
		redirectTo = '';
		message = '';
		result = undefined;
		open = true;
		void load();
	}
	async function load() {
		result = await api('GET', `taxonomies/${taxonomy!.handle}/uses`);
	}

	async function remove(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !matches || !taxonomy || !view || view.restricted) return;
		busy = true;
		const { handle, title } = taxonomy;
		const answer = await api('DELETE', `taxonomies/${handle}`, {
			seen: view.seen,
			handle,
			...(redirectTo && { redirectTo }),
		});
		if (!answer.ok) {
			message =
				answer.status === 409
					? 'The terms or their entries changed meanwhile. Nothing was deleted. Check the text above and repeat.'
					: answer.message;
			if (answer.status === 409) await load();
			busy = false;
			return;
		}
		busy = false;
		open = false;
		toast.success(`${title} deleted`, {
			description: 'Restore it within 30 days from Deleted taxonomies.',
			duration: 10_000,
			action: {
				label: 'Undo',
				onClick: () => void restoreThing('taxonomies', { name: handle, title }),
			},
		});
		changes.taxonomies++;
		ondeleted();
	}
</script>

{#if taxonomy}
	<Dialog
		bind:open
		title="Delete {taxonomy.title} and its {count(taxonomy.terms, 'term')}?"
		description="You can restore it from Deleted for 30 days. Entries stay."
	>
		{#if result && !result.ok}
			<TableState title="Unable to load the uses" message={result.message} onretry={load} />
		{:else if !view}
			<Skeleton class="h-24 w-full" />
		{:else if view.restricted}
			<Alert variant="warning" title="Some uses are restricted">
				Your role does not cover everything that uses these terms. Ask a site administrator to
				delete the taxonomy.
			</Alert>
		{:else}
			<form id="delete-taxonomy" class="flex flex-col gap-4" onsubmit={remove} novalidate>
				{#if (taxonomy.route && taxonomy.terms > 0) || view.uses.length > 0}
					<Alert
						variant="warning"
						title={taxonomy.route && taxonomy.terms > 0
							? `${count(taxonomy.terms, 'term page')} will stop working`
							: undefined}
					>
						{#if view.uses.length > 0}
							Entries {places && `in ${places} `}lose their {taxonomy.title.toLowerCase()}.
						{/if}
					</Alert>
				{/if}
				{#if message}<Alert>{message}</Alert>{/if}
				{#if taxonomy.route && taxonomy.terms > 0}
					<SubstitutePage id="delete-taxonomy-redirect" bind:value={redirectTo} />
				{/if}
				<Field id="delete-taxonomy-handle" label="Type {taxonomy.handle} to confirm">
					{#snippet children(control)}
						<Input
							{...control}
							bind:value={typed}
							data-autofocus
							autocomplete="off"
							autocapitalize="off"
							spellcheck={false}
						/>
					{/snippet}
				</Field>
			</form>
		{/if}
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>
				{view?.restricted ? 'Close' : 'Cancel'}
			</Button>
			{#if !view?.restricted}
				<Button
					variant="destructive"
					type="submit"
					form="delete-taxonomy"
					disabled={!matches || !view || busy}
				>
					Delete taxonomy
				</Button>
			{/if}
		{/snippet}
	</Dialog>
{/if}
