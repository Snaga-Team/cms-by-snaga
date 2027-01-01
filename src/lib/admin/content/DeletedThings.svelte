<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { DeletedThing, DeletedThings } from '../../server/taxonomies/taxonomies-types.ts';
	import { api, apiAs, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { restoreThing } from '../restore-things.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Caption from '../ui/Caption.svelte';
	import DeletedList from './DeletedList.svelte';
	import NotFound from '../NotFound.svelte';

	const kinds = {
		taxonomy: {
			things: 'taxonomies',
			restores:
				'Entries that still refer to its terms show them again, live ones too. Entries that got a replacement keep it.',
			erases: 'The taxonomy and its terms are',
		},
		term: {
			things: 'terms',
			restores:
				'Entries that still refer to the term show it again, live ones too. Entries that got a replacement keep it.',
			erases: 'The term is',
		},
		'global set': {
			things: 'global sets',
			restores: 'The site shows its live values again at once. Its drafts stay drafts.',
			erases: 'The set and its drafts are',
		},
		menu: {
			things: 'menus',
			restores: 'The site shows the menu again at once. Its drafts stay drafts.',
			erases: 'The menu and its drafts are',
		},
		template: {
			things: 'templates',
			restores:
				'Its layouts and their drafts come back. Collections and pages that got a replacement keep it.',
			erases: 'The template, its layouts and their drafts are',
		},
		'shared section': {
			things: 'shared sections',
			restores: 'Its variants and their drafts come back. No page has it until someone adds it.',
			erases: 'The section, its variants and their drafts are',
		},
		form: {
			things: 'forms',
			restores:
				'It comes back with its fields and settings. Pages that still have it show it again.',
			erases: 'The form and its settings are',
		},
	};
	interface Props {
		thing: keyof typeof kinds;
		/** Of the list they were in: `taxonomies`, `taxonomies/<handle>`, `globals`, `navigation`, `templates`, `sections` or `forms`. */
		path: string;
	}
	let { thing, path }: Props = $props();
	const { things, restores, erases } = $derived(kinds[thing]);

	let result = $state.raw<ApiResult<DeletedThings>>();
	let search = $state('');
	/** What a question is about. */
	let target = $state.raw<DeletedThing>();
	let restoring = $state(false);

	const list = $derived(result?.ok ? result.data : undefined);
	const rows = $derived(
		(list?.rows ?? []).filter(({ name, title }) =>
			`${title}\n${name}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);

	async function load() {
		result = await apiAs<DeletedThings>('GET', `${path}/deleted`);
	}
	$effect(() => {
		void changes.taxonomies;
		void changes.globals;
		void changes.navigation;
		void changes.templates;
		void changes.forms;
		void load();
	});

	/** The row with the focused button is gone. */
	const leaveRow = () => document.getElementById('main')?.focus();

	async function restore(row: DeletedThing) {
		await restoreThing(path, row);
		leaveRow();
	}
	async function erase({ name, title }: DeletedThing) {
		const answer = await api('DELETE', `${path}/deleted/${name}`);
		if (answer.ok) toast.success(`${title} deleted permanently`);
		else toast.error(`The ${thing} was not deleted`, { description: answer.message });
		await load();
		leaveRow();
	}
</script>

{#if result?.status === 404}
	<NotFound
		thing={thing === 'global set'
			? 'Global set'
			: thing === 'menu'
				? 'Menu'
				: thing === 'template'
					? 'Template'
					: thing === 'form'
						? 'Form'
						: 'Taxonomy'}
	/>
{:else}
	<DeletedList
		{thing}
		{things}
		context={list?.title ?? 'Back'}
		back="/admin/{path}"
		{result}
		onretry={load}
		{rows}
		total={list?.rows.length}
		keyOf={(row) => row.name}
		nameOf={(row) => row.title}
		mayAct={() => !!list?.mayManage}
		{search}
		onsearch={(value) => (search = value)}
		narrowed={{ active: !!search, clear: () => (search = '') }}
		leading={1}
		width="w-16"
		onrestore={(row) => {
			target = row;
			restoring = true;
		}}
		onerase={(row) => void erase(row)}
		eraseTitle={(row) => `Delete ${row?.title} permanently?`}
		eraseDescription="{erases} removed from the site folder. This cannot be undone."
	>
		{#snippet head()}
			<th>Title</th>
		{/snippet}
		{#snippet cells(row)}
			<td class="w-2/5 max-w-0 min-w-60">
				<p class="truncate font-medium" title={row.title}>{row.title}</p>
				<Caption verbatim class="truncate">{row.name}</Caption>
			</td>
		{/snippet}
	</DeletedList>
	<AlertDialog
		bind:open={restoring}
		title="Restore {target?.title}?"
		description={restores}
		confirm="Restore {thing}"
		onconfirm={() => target && void restore(target)}
	/>
{/if}
