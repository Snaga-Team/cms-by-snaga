<script lang="ts">
	import {
		kindOfLink,
		linkIn,
		linkKinds,
		urlProblem,
		type LinkKind,
		type LinkUse,
	} from '../../relations.ts';
	import type { AssetList, AssetRow } from '../../server/assets/assets-types.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import type { TermName } from '../../server/content/content-types.ts';
	import type { EntryName } from '../../server/content/related-types.ts';
	import { api } from '../api.ts';
	import type { Names } from '../../merge.ts';
	import Button from '../ui/Button.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import ChooseAssets from '../assets/ChooseAssets.svelte';
	import { EntryLookup } from './entry-names.svelte.ts';
	import EntrySearch from './EntrySearch.svelte';

	/** One link: where it goes, its text and how it opens. */
	interface Props {
		field: Extract<FieldDefinition, { type: 'link' }>;
		value: unknown;
		names: Names;
		locale: string;
		onentries?: ((entries: EntryName[]) => void) | undefined;
		/** By taxonomy. Undefined without the right to see them. */
		terms: Record<string, TermName[]> | undefined;
		files: Record<string, AssetRow>;
		seesLibrary: boolean;
		readonly: boolean;
		onfiles: (rows: AssetRow[]) => void;
		control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid'?: true };
	}
	let {
		field,
		value = $bindable(),
		names,
		locale,
		onentries,
		terms,
		files,
		seesLibrary,
		readonly,
		onfiles,
		control,
	}: Props = $props();

	const kinds: Record<LinkKind, string> = {
		page: 'Page',
		entry: 'Entry',
		term: 'Term',
		asset: 'File',
		url: 'URL',
		email: 'Email',
		phone: 'Phone',
		anchor: 'Place on the page',
	};
	/** What the stored address starts with. */
	const starts: Partial<Record<LinkKind, string>> = {
		email: 'mailto:',
		phone: 'tel:',
		anchor: '#',
	};

	const link = $derived(linkIn(value));
	/** The choice of a person before there is a target. */
	let picked = $state<LinkKind>();
	/** The text and the settings, typed before the target. */
	let waiting = $state.raw<LinkUse>({});
	const kind = $derived.by(() => {
		if (!link) return picked;
		const own = kindOfLink(link);
		// While an address is typed it may look like another kind.
		return picked === 'url' && link.url !== undefined ? picked : own;
	});
	const current = $derived(link ?? waiting);
	const offered = $derived(
		linkKinds
			.filter((name) => name === kind || (field.targets?.includes(name) ?? true))
			.map((name) => ({ value: name, label: kinds[name] })),
	);
	const isUrl = $derived(kind && !['page', 'entry', 'term', 'asset'].includes(kind));
	const start = $derived((kind && starts[kind]) ?? '');
	const text = $derived((link?.url ?? '').slice(start.length));
	const problem = $derived(
		link?.url && kind === 'url' && !readonly ? urlProblem(link.url) : undefined,
	);

	const withoutTarget = ({ entry: _e, term: _t, asset: _a, url: _u, ...rest }: LinkUse) => rest;
	function set(target: LinkUse, extras: LinkUse = {}) {
		const settings = Object.entries({ ...withoutTarget(current), ...withoutTarget(extras) });
		// Off and empty are the same as not there.
		waiting = Object.fromEntries(settings.filter(([, setting]) => setting));
		const goes = Object.entries(target).filter(([, id]) => id);
		value = goes.length > 0 ? [{ ...Object.fromEntries(goes), ...waiting }] : undefined;
	}
	const target = $derived(
		link && { entry: link.entry, term: link.term, asset: link.asset, url: link.url },
	);
	const change = (extras: LinkUse) => set(target ?? {}, extras);
	function choose(next: string) {
		picked = (next || undefined) as LinkKind | undefined;
		set({});
	}

	const id = $derived(link?.entry ?? link?.term ?? link?.asset ?? '');
	const lookup = new EntryLookup({
		ids: () => (link?.entry ? [link.entry] : []),
		names: () => names,
		locale: () => locale,
		onentries: (found) => onentries?.(found),
	});
	const nameOf = (id: string) => names[id]?.name ?? (lookup.isWaiting(id) ? 'Loading…' : 'Missing');
	function chooseEntry(entry: EntryName) {
		onentries?.([entry]);
		set({ entry: entry.id });
	}
	const targets = $derived.by(() => {
		const options = Object.values(terms ?? {})
			.flat()
			.map((term) => ({ value: term.id, label: term.name }));
		return id && !options.some((option) => option.value === id)
			? [{ value: id, label: names[id]?.name ?? 'Missing' }, ...options]
			: options;
	});

	/** A file can be in any container, so the person chooses where to look. */
	let containers = $state.raw<{ value: string; label: string }[]>();
	let container = $state('');
	let choosing = $state(false);
	let failure = $state('');
	async function openLibrary() {
		failure = '';
		if (!containers) {
			const result = await api('GET', 'assets');
			if (!result.ok) {
				failure = result.message;
				return;
			}
			containers = result.data.containers.map(({ handle, title }) => ({
				value: handle,
				label: title,
			}));
			container = files[id]?.container ?? containers[0]?.value ?? '';
		}
		choosing = container !== '' && containers.length === 1;
	}
	const settings = [
		['new_tab', 'Open in a new tab'],
		['nofollow', 'No follow'],
		['sponsored', 'Sponsored'],
	] as const;
</script>

{#if readonly}
	<Input
		{...control}
		class="h-10"
		value={link ? [id ? nameOf(id) : link.url, link.label].filter(Boolean).join(' · ') : ''}
		placeholder="Empty"
		readonly
	/>
{:else}
	<div role="group" aria-label={field.label} class="flex flex-col gap-4 border p-3">
		<div class="grid gap-4 @lg:grid-cols-[12rem_minmax(0,1fr)]">
			<Select
				{...control}
				bind:value={() => kind ?? '', choose}
				options={offered}
				placeholder="Choose a target…"
				emptyLabel="No link"
			/>
			{#if kind === 'asset'}
				<div class="flex flex-wrap items-center gap-2">
					{#if id}<span class="min-w-0 truncate">{names[id]?.name ?? 'Missing file'}</span>{/if}
					{#if !seesLibrary}
						<p class="text-muted-foreground">Your role does not open the library.</p>
					{:else if containers && containers.length > 1}
						<Select
							aria-label="Container"
							class="w-40!"
							bind:value={container}
							options={containers}
						/>
						<Button variant="outline" onclick={() => (choosing = true)}>Choose file</Button>
					{:else}
						<Button variant="outline" onclick={openLibrary}>
							{id ? 'Change file' : 'Choose file'}
						</Button>
					{/if}
					{#if failure}<p class="text-danger-text">{failure}</p>{/if}
				</div>
			{:else if isUrl}
				<Input
					aria-label="{field.label}, {kinds[kind!].toLowerCase()}"
					aria-invalid={problem ? true : undefined}
					bind:value={
						() => text, (next: string) => set({ url: next.trim() && `${start}${next.trim()}` })
					}
					placeholder={{ url: 'https://', email: 'name@example.com', phone: '+1 555 0100' }[
						kind as string
					] ?? 'part-of-the-page'}
					autocomplete="off"
					spellcheck={false}
				/>
			{:else if kind === 'page' || kind === 'entry'}
				<EntrySearch
					id="{control.id}-target"
					aria-label="{field.label}, {kinds[kind].toLowerCase()}"
					value={id}
					label={id ? nameOf(id) : ''}
					{locale}
					links={[kind]}
					showCollection={kind === 'entry'}
					placeholder="Choose…"
					onchoose={chooseEntry}
				/>
			{:else if kind}
				<Select
					aria-label="{field.label}, {kinds[kind].toLowerCase()}"
					bind:value={() => id, (next) => set({ term: next })}
					options={targets}
					placeholder={targets.length > 0 ? 'Choose…' : 'Nothing to choose'}
				/>
			{/if}
		</div>
		{#if problem}<p class="text-danger-text">The address {problem}</p>{/if}
		{#if kind}
			<Field id="{control.id}-text" label="Link text" hint="Empty: the title of the target.">
				{#snippet children(attributes)}
					<Input
						{...attributes}
						bind:value={() => current.label ?? '', (label: string) => change({ label })}
						autocomplete="off"
					/>
				{/snippet}
			</Field>
			<div class="flex flex-wrap gap-x-6 gap-y-2">
				{#each settings as [name, label] (name)}
					<CheckboxRow
						class="min-h-6"
						checked={current[name] === true}
						onCheckedChange={(on) => change({ [name]: on === true })}
					>
						{label}
					</CheckboxRow>
				{/each}
			</div>
		{/if}
	</div>
{/if}

{#if choosing}
	<ChooseAssets
		bind:open={choosing}
		field={{
			handle: field.handle,
			label: field.label,
			type: 'assets',
			container,
			folder: '',
			max: 1,
			required: false,
			localizable: true,
		}}
		title="Choose file"
		chosen={link?.asset ? [link.asset] : []}
		{files}
		onchoose={(rows, [asset]) => {
			onfiles(rows);
			set({ asset });
		}}
	/>
{/if}
