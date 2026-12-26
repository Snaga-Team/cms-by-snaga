<script lang="ts" module>
	import type { ApiResult as Result } from '../api.ts';

	/** Another look of the file, shown together with the places that get it. */
	export interface AssetChange {
		title: string;
		/** The picture that is not saved yet, or the file as it was. */
		src?: string;
		asset?: AssetRow;
		details: string;
		/** `the new picture`. */
		receives: string;
		action: string;
		send: (seen: string) => Promise<Result<unknown>>;
		ondone: () => void;
	}
</script>

<script lang="ts">
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { Uses } from '../../server/assets/uses.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { impactOf, sentences } from './asset-impact.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import { restoreAsset } from './restore-asset.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import { explain, sendFile } from './uploads.svelte.ts';
	import ChooseAssets from './ChooseAssets.svelte';
	import UsesChange from './UsesChange.svelte';
	import UsesDelete from './UsesDelete.svelte';
	import UsesList from './UsesList.svelte';
	import UsesQuestion from './UsesQuestion.svelte';
	import UsesReassign from './UsesReassign.svelte';
	import UsesReplace from './UsesReplace.svelte';
	import UsesRestricted from './UsesRestricted.svelte';

	interface Props {
		asset: AssetRow;
		mayManage: boolean;
		ongone: () => void;
	}
	let { asset, mayManage, ongone }: Props = $props();

	/** One window. `force` and `stale` are questions over the step before them. */
	type Step = 'uses' | 'delete' | 'reassign' | 'replace' | 'change' | 'force' | 'stale';

	let shown = $state(false);
	/** A window made anew is above the one it was opened from. */
	let round = $state(0);
	let picking = $state(false);
	/** The last one is on the screen, Cancel goes back to the one before it. */
	let steps = $state.raw<Step[]>(['uses']);
	const step = $derived(steps.at(-1)!);

	let result = $state.raw<ApiResult<Uses>>();
	let page = $state(0);
	let busy = $state(false);
	let error = $state.raw<{ message: string; problems: string[] }>();
	/** The other file for all places. */
	let target = $state.raw<AssetRow>();
	/** New contents. */
	let file = $state.raw<File>();
	let picture = $state('');
	let change = $state.raw<AssetChange>();
	let progress = $state(0);
	let replacement = $state<UsesReplace>();
	let opener: HTMLElement | null = null;

	const path = $derived(`assets/${asset.container}/files/${asset.id}` as const);
	const view = $derived(result?.ok ? result.data : undefined);
	const uses = $derived(view?.uses ?? []);
	const closed = $derived(mayManage && view?.restricted);

	const impact = $derived(impactOf(uses));
	const live = $derived(impact.live);
	const drafts = $derived(impact.drafts);
	const liveNames = $derived(impact.liveNames);
	const title = $derived.by(() => {
		if (closed) return 'Used in';
		switch (step) {
			case 'uses':
				return view ? `Used in ${count(uses.length, 'place')}` : 'Used in';
			case 'delete':
				return `Delete ${asset.name}?`;
			case 'force':
				return `Delete ${asset.name} anyway?`;
			case 'reassign':
				return `Reassign ${count(uses.length, 'reference')}?`;
			case 'replace':
				return 'Replace file contents?';
			case 'change':
				return change?.title ?? '';
			case 'stale':
				return 'References changed';
		}
	});
	const description = $derived.by(() => {
		if (!view || closed) return undefined;
		if (step === 'delete' && uses.length === 0) {
			return 'No CMS content uses this file. External links may break. Restore it within 30 days from More → Deleted files.';
		}
		if (step === 'reassign') {
			return sentences(
				live.length > 0 && `${liveNames} ${live.length > 1 ? 'update' : 'updates'} immediately.`,
				drafts > 0 && `${count(drafts, 'draft')} ${drafts > 1 ? 'stay' : 'stays'} unpublished.`,
				'Both files remain in Assets.',
			);
		}
		return undefined;
	});

	/** Shows what another look changes. The window that made it stays open below. */
	export function review(next: AssetChange) {
		change = next;
		open('change');
	}

	export function open(first: 'uses' | 'delete' | 'replace' | 'change') {
		opener = document.activeElement as HTMLElement | null;
		steps = [first];
		target = undefined;
		result = undefined;
		choose(undefined);
		error = undefined;
		round++;
		shown = true;
		void load();
	}

	async function load() {
		const next = await api('GET', `${path}/uses`);
		result = next;
		page = 0;
	}

	/** The button with the focus is gone with its step. */
	async function show(next: Step[]) {
		steps = next;
		error = undefined;
		await tick();
		document.querySelector<HTMLElement>('[role=dialog]')?.focus();
	}
	const back = () => (steps.length > 1 ? void show(steps.slice(0, -1)) : (shown = false));

	function onCloseAutoFocus(event: Event) {
		event.preventDefault();
		if (picking) return;
		if (opener?.isConnected) opener.focus();
		else document.getElementById('main')?.focus();
	}

	function pick() {
		picking = true;
		shown = false;
	}
	/** The library closed, with a file or without. */
	function picked(row?: AssetRow) {
		picking = false;
		shown = true;
		if (!row) return;
		if (row.id === asset.id) {
			error = {
				message: `${row.name} is the file to be replaced. Choose another one.`,
				problems: [],
			};
			return;
		}
		target = row;
		void show(step === 'reassign' ? steps : [...steps, 'reassign']);
	}

	function choose(next: File | undefined) {
		if (picture) URL.revokeObjectURL(picture);
		file = next;
		picture = next?.type.startsWith('image/') ? URL.createObjectURL(next) : '';
		progress = 0;
		error = undefined;
	}
	$effect(() => () => {
		if (picture) URL.revokeObjectURL(picture);
	});

	function failed(code: unknown, message: string, problems: unknown = []) {
		if (code === 'uses-changed') void show([...steps, 'stale']);
		else error = { message, problems: problems as string[] };
	}
	const failedAs = ({ message, details }: Extract<ApiResult<unknown>, { ok: false }>) => {
		const { error, problems } = (details ?? {}) as { error?: string; problems?: string[] };
		failed(error, message, problems);
	};

	async function remove() {
		if (!view || busy) return;
		busy = true;
		const answer = await api('DELETE', path, { seen: view.seen });
		busy = false;
		if (!answer.ok) return failedAs(answer);
		const { id, name } = asset;
		opener = null;
		shown = false;
		toast.success(`${name} deleted`, {
			description: 'Restore it within 30 days from Deleted files.',
			duration: 10_000,
			action: { label: 'Undo', onClick: () => void restoreAsset({ id, name }) },
		});
		ongone();
		changes.assets++;
	}

	async function reassign() {
		if (!view || !target || busy) return;
		busy = true;
		const answer = await api('POST', `${path}/reassign`, { to: target.id, seen: view.seen });
		if (!answer.ok) {
			busy = false;
			return failedAs(answer);
		}
		toast.success(`${count(uses.length, 'reference')} reassigned to ${target.name}`);
		changes.assets++;
		// Who came to delete the file can do it now.
		if (steps.includes('delete')) {
			await load();
			void show(['delete']);
		} else {
			shown = false;
		}
		busy = false;
	}

	async function replace() {
		if (!view || !file || busy) return;
		busy = true;
		const { name } = asset;
		const { answer } = sendFile(
			'PUT',
			`${path}?${new URLSearchParams({ seen: view.seen })}`,
			file,
			(percent) => (progress = percent),
			() => (progress = 100),
		);
		const { status, body } = await answer;
		busy = false;
		if (status !== 200) return failed(body?.error, explain({ status, body }));
		shown = false;
		toast.success(`${name} has new contents`, {
			description: 'The former contents are in Version history.',
		});
		changes.assets++;
	}

	async function apply() {
		if (!view || !change || busy) return;
		busy = true;
		const answer = await change.send(view.seen);
		busy = false;
		if (!answer.ok) return failedAs(answer);
		shown = false;
		change.ondone();
		changes.assets++;
	}

	async function refresh() {
		busy = true;
		// The number on the card is old too.
		changes.assets++;
		await load();
		busy = false;
		await show(steps.filter((name) => name !== 'stale' && name !== 'force'));
	}
</script>

{#key round}
	<Dialog
		bind:open={() => shown, (next) => !busy && (shown = next)}
		{title}
		{description}
		{onCloseAutoFocus}
		class={step === 'force' || step === 'stale' ? 'max-w-100' : 'max-w-160'}
	>
		<div class="flex flex-col gap-4">
			{#if result && !result.ok}
				<TableState title="Unable to load the uses" message={result.message} onretry={load} />
			{:else if !view}
				<div class="flex flex-col gap-3" role="status" aria-label="Loading the uses">
					<Skeleton class="h-16 w-full" />
					<Skeleton class="h-10 w-full" />
				</div>
			{:else if closed}
				<UsesRestricted {asset} {uses} bind:page newTab={step === 'change'} />
			{:else if step === 'uses'}
				<UsesList {asset} {view} bind:page />
			{:else if step === 'delete'}
				<UsesDelete {asset} {uses} {impact} bind:page />
			{:else if step === 'force'}
				<UsesQuestion
					icon={Trash2}
					color="bg-destructive-subtle text-destructive-subtle-foreground"
					text={sentences(
						live.length > 0 && `${liveNames} will lose this file on the live site.`,
						`${count(uses.length, 'reference')} will break. You can restore the file for 30 days.`,
					)}
				/>
			{:else if step === 'stale'}
				<UsesQuestion
					icon={RefreshCw}
					color="bg-warning-subtle text-warning-subtle-foreground"
					text="The file or the list of its uses changed. No files or references were modified. Review the current list before continuing."
				/>
			{:else if step === 'reassign' && target}
				<UsesReassign {asset} {target} {uses} bind:page />
			{:else if step === 'replace'}
				<UsesReplace
					bind:this={replacement}
					{asset}
					{file}
					{picture}
					{busy}
					{progress}
					count={uses.length}
					{impact}
					onchoose={choose}
				/>
			{:else if step === 'change' && change}
				<UsesChange {change} {uses} {impact} bind:page />
			{/if}

			{#if error}
				<Alert title={error.problems.length > 0 ? error.message : undefined}>
					{#if error.problems.length > 0}
						<ul>
							{#each error.problems as problem (problem)}<li>{problem}</li>{/each}
						</ul>
					{:else}
						{error.message}
					{/if}
				</Alert>
			{/if}
		</div>

		{#snippet footer()}
			{#if !view || closed || (step === 'uses' && !mayManage)}
				<Button variant="outline" onclick={() => (shown = false)}>Close</Button>
			{:else if step === 'uses'}
				<div class="mr-auto flex flex-wrap gap-2">
					<Button variant="outline" onclick={() => show(['uses', 'replace'])}>
						Replace file contents…
					</Button>
					{#if uses.length > 0}
						<Button variant="outline" onclick={pick}>
							{uses.length > 1 ? `Reassign all ${uses.length} uses…` : 'Reassign the use…'}
						</Button>
					{/if}
				</div>
				<Button variant="ghost" onclick={() => show(['uses', 'delete'])}>Delete file…</Button>
			{:else}
				<Button variant="outline" disabled={busy} onclick={back}>Cancel</Button>
				{#if step === 'delete' && uses.length > 0}
					<Button variant="destructive" onclick={() => show([...steps, 'force'])}>
						Delete anyway…
					</Button>
					<Button onclick={pick}>Replace with another asset</Button>
				{:else if step === 'delete' || step === 'force'}
					<Button variant="destructive" disabled={busy} onclick={remove}>
						{step === 'force' ? `Delete ${asset.name}` : 'Delete file'}
					</Button>
				{:else if step === 'reassign'}
					<Button variant="outline" disabled={busy} onclick={pick}>Choose another file</Button>
					<Button disabled={busy} onclick={reassign}>
						Reassign {count(uses.length, 'reference')}
					</Button>
				{:else if step === 'change' && change}
					<Button disabled={busy} onclick={apply}>
						{change.action}{uses.length > 0 ? ` to ${count(uses.length, 'use')}` : ''}
					</Button>
				{:else if step === 'replace'}
					<Button
						variant={file ? 'outline' : 'primary'}
						disabled={busy}
						onclick={() => replacement?.browse()}
					>
						{file ? 'Choose another file' : 'Choose a file'}
					</Button>
					{#if file}<Button disabled={busy} onclick={replace}>Replace file contents</Button>{/if}
				{:else}
					<Button disabled={busy} onclick={refresh}>Refresh uses</Button>
				{/if}
			{/if}
		{/snippet}
	</Dialog>
{/key}

{#if picking}
	<ChooseAssets
		bind:open={() => picking, (next) => !next && picking && picked()}
		field={{
			handle: 'replacement',
			label: 'Replacement',
			required: true,
			localizable: true,
			type: 'assets',
			container: asset.container,
			folder: '',
			max: 1,
		}}
		title="Choose a replacement"
		chosen={target ? [target.id] : []}
		files={target ? { [target.id]: target } : {}}
		onchoose={(rows, [id]) => picked(rows.find((row) => row.id === id) ?? target)}
	/>
{/if}
