<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { TermRow } from '../../server/taxonomies/taxonomies-types.ts';
	import type { Uses } from '../../server/assets/uses.ts';
	import { api, type ApiResult } from '../api.ts';
	import { impactOf } from '../assets/asset-impact.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import { restoreThing } from '../restore-things.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';
	import SubstitutePage from '../content/SubstitutePage.svelte';

	interface Props {
		taxonomy: string;
		/** All terms: any other one can be the replacement. */
		terms: TermRow[];
		ondeleted: () => void;
	}
	let { taxonomy, terms, ondeleted }: Props = $props();

	let open = $state(false);
	/** Those that are still to delete. */
	let targets = $state.raw<TermRow[]>([]);
	/** In the order of `targets`. */
	let results = $state.raw<ApiResult<Uses>[]>();
	let replacement = $state('');
	/** For pages of terms without a replacement. */
	let redirectTo = $state('');
	/** To the replacement. */
	let redirect = $state(true);
	let error = $state.raw<{ message: string; problems: string[] }>();
	let busy = $state(false);

	const failed = $derived(results?.find((result) => !result.ok));
	const views = $derived(results?.flatMap((result) => (result.ok ? result.data : [])));
	const uses = $derived((views ?? []).flatMap((view) => view.uses));
	const impact = $derived(impactOf(uses));
	const restricted = $derived(views?.some((view) => view.restricted));
	const single = $derived(targets.length === 1);
	const name = $derived(single ? targets[0]!.name : count(targets.length, 'term'));
	const others = $derived(
		terms
			.filter(({ key }) => !targets.some((target) => target.key === key))
			.map(({ key, name }) => ({ value: key, label: name })),
	);

	export function ask(chosen: TermRow[]) {
		targets = chosen;
		replacement = redirectTo = '';
		redirect = true;
		error = undefined;
		open = true;
		void load();
	}
	async function load() {
		results = undefined;
		results = await Promise.all(
			targets.map(({ key }) => api('GET', `taxonomies/${taxonomy}/terms/${key}/uses`)),
		);
	}

	/** One by one: each term is replaced everywhere or nowhere. */
	async function remove() {
		if (busy || !views || restricted) return;
		busy = true;
		error = undefined;
		const other = terms.find(({ key }) => key === replacement);
		const substitute = other ? redirect && other.address : redirectTo;
		const gone: TermRow[] = [];
		for (const [index, term] of targets.entries()) {
			const answer = await api('DELETE', `taxonomies/${taxonomy}/terms/${term.key}`, {
				seen: views[index]!.seen,
				...(replacement && { replacement }),
				...(substitute && { redirectTo: substitute }),
			});
			if (answer.ok) {
				gone.push(term);
				continue;
			}
			const { problems = [] } = (answer.details ?? {}) as { problems?: string[] };
			error = {
				message: `${term.name} was not deleted. ${
					answer.status === 409
						? 'The term or its entries changed meanwhile. Check the text above and repeat.'
						: answer.message
				}`,
				problems,
			};
			break;
		}
		if (gone.length > 0) finish(gone);
		if (error) {
			targets = targets.filter((term) => !gone.includes(term));
			await load();
		} else {
			open = false;
		}
		busy = false;
	}

	function finish(gone: TermRow[]) {
		const wasReplaced = !!replacement && uses.length > 0;
		toast.success(`${gone.length === 1 ? gone[0]!.name : count(gone.length, 'term')} deleted`, {
			description: 'Restore within 30 days from Deleted terms.',
			duration: 10_000,
			action: {
				label: 'Undo',
				onClick: async () => {
					for (const { key, name } of gone) {
						await restoreThing(
							`taxonomies/${taxonomy}`,
							{ name: key, title: name },
							wasReplaced ? 'Entries keep the replacement.' : undefined,
						);
					}
				},
			},
		});
		changes.taxonomies++;
		ondeleted();
	}
</script>

<Dialog
	bind:open={() => open, (next) => !busy && (open = next)}
	title="Delete {name}?"
	description="You can restore {single ? 'it' : 'them'} from Deleted for 30 days. Entries stay."
>
	{#if failed && !failed.ok}
		<TableState title="Unable to load the uses" message={failed.message} onretry={load} />
	{:else if !views}
		<Skeleton class="h-24 w-full" />
	{:else}
		<div class="flex flex-col gap-4">
			{#if restricted}
				<Alert variant="warning" title="Some uses are restricted">
					Your role does not cover everything that uses {single ? 'this term' : 'these terms'}. Ask
					a site administrator to delete {single ? 'it' : 'them'}.
				</Alert>
			{:else if uses.length === 0}
				<p class="text-muted-foreground">Nothing uses {single ? 'this term' : 'these terms'}.</p>
			{:else}
				<Field
					id="term-replacement"
					label="Replace with"
					hint={replacement
						? 'Every place gets this term, or nothing changes.'
						: `What uses ${single ? 'it' : 'them'} loses the ${single ? 'term' : 'terms'} until you restore ${single ? 'it' : 'them'}.`}
				>
					{#snippet children(control)}
						<Select
							{...control}
							bind:value={replacement}
							options={others}
							emptyLabel="No replacement"
							placeholder="No replacement"
						/>
					{/snippet}
				</Field>
				<Alert variant="warning" title="Used in {count(uses.length, 'place')}">
					{#if impact.live.length > 0}
						{impact.liveNames}
						{impact.live.length > 1 ? 'change' : 'changes'} on the live site at once.
					{/if}
					{#if impact.drafts > 0}
						{count(impact.drafts, 'draft')}
						{impact.drafts > 1 ? 'change and stay' : 'changes and stays'} unpublished.
					{/if}
				</Alert>
			{/if}
			{#if !restricted && targets.some(({ address }) => address)}
				{#if replacement}
					<RedirectOption
						id="term-replacement-redirect"
						bind:checked={redirect}
						label="Redirect visitors to the replacement"
						note="301 from the {single ? 'page of the term' : 'pages of the terms'}."
					/>
				{:else}
					<SubstitutePage id="term-redirect" bind:value={redirectTo} />
				{/if}
			{/if}
			{#if error}
				<Alert>
					<p>{error.message}</p>
					{#if error.problems.length > 0}
						<ul>
							{#each error.problems as problem (problem)}<li>{problem}</li>{/each}
						</ul>
					{/if}
				</Alert>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="outline" disabled={busy} onclick={() => (open = false)}>
			{restricted ? 'Close' : 'Cancel'}
		</Button>
		{#if !restricted}
			<Button variant="destructive" disabled={!views || !!failed || busy} onclick={remove}>
				{replacement && uses.length > 0
					? 'Replace and delete'
					: `Delete ${single ? 'term' : 'terms'}`}
			</Button>
		{/if}
	{/snippet}
</Dialog>
