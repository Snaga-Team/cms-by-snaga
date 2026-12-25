<script lang="ts">
	import {
		ADVANCED,
		canonicalIn,
		canonicalProblem,
		CLOSED,
		robotsContent,
		type Canonical,
	} from '../../indexing.ts';
	import type { PageSeo } from '../../server/content/content-types.ts';
	import type { EntryName } from '../../server/content/related-types.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import { EntryLookup } from '../content/entry-names.svelte.ts';
	import EntrySearch from '../content/EntrySearch.svelte';
	import Button from '../ui/Button.svelte';
	import Disclosure from '../ui/Disclosure.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';

	/** The canonical URL of an entry and what search engines may do with it. */
	interface Props {
		form: DraftForm;
		seo: PageSeo['indexing'];
		readonly: boolean;
	}
	let { form, seo, readonly }: Props = $props();
	const id = $props.id();

	const errorOf = (handle: string) => form.errors.find((error) => error.handle === handle)?.message;
	const isWrong = $derived(
		['canonical', 'seo_index', 'seo_follow'].some((handle) => errorOf(handle)),
	);
	const isShown = $derived(isWrong || form.opened.has(ADVANCED));
	let showsRobots = $state(false);

	const self = $derived(seo?.self);
	const isSelf = (chosen: Canonical | undefined) =>
		chosen !== undefined && 'entry' in chosen && chosen.entry === self;
	/** Of the origin, for a translation without a choice of its own. */
	const inherited = $derived(canonicalIn(form.originAt('canonical')));
	const own = $derived(canonicalIn(form.values.canonical));
	const chosen = $derived.by(() => {
		const found = own ?? inherited;
		return isSelf(found) ? undefined : found;
	});
	type Kind = 'auto' | 'entry' | 'url';
	/** The choice of a person before there is a target. */
	let picked = $state<Kind>();
	const kind = $derived<Kind>(picked ?? (!chosen ? 'auto' : 'entry' in chosen ? 'entry' : 'url'));
	const url = $derived(chosen && 'url' in chosen ? chosen.url : '');
	const entry = $derived(chosen && 'entry' in chosen ? chosen.entry : '');
	const error = $derived(errorOf('canonical') ?? (url ? canonicalProblem(url) : undefined));

	/** The origin has a URL, so the translation has to say that it wants its own address. */
	const automatic = () => (inherited && !isSelf(inherited) ? [{ entry: self }] : undefined);
	function choose(next: string) {
		picked = next as Kind;
		form.set('canonical', automatic());
	}
	const lookup = new EntryLookup({
		ids: () => (entry ? [entry] : []),
		names: () => form.names,
		locale: () => form.locale,
		onentries: (found) => form.learnEntries(found),
	});
	const entryName = $derived(
		!entry ? '' : (form.related[entry]?.name ?? (lookup.isWaiting(entry) ? 'Loading…' : 'Missing')),
	);
	function chooseEntry(chosen: EntryName) {
		form.learnEntries([chosen]);
		form.set('canonical', [{ entry: chosen.id }]);
	}

	type Toggle = 'seo_index' | 'seo_follow';
	const isOn = (handle: Toggle) => (form.values[handle] ?? form.originAt(handle)) !== false;
	/** What is the same without a value is not kept in the file. */
	function turn(handle: Toggle, on: boolean) {
		const above = form.originAt(handle) !== false;
		form.set(handle, on === above ? undefined : on);
	}
	const robots = $derived(
		!seo
			? undefined
			: seo.isLocked
				? CLOSED
				: robotsContent({
						...seo.collection,
						index: seo.collection.index && isOn('seo_index'),
						follow: seo.collection.follow && isOn('seo_follow'),
					}),
	);
	const reason = (name: 'index' | 'follow') =>
		!seo || (!seo.isLocked && seo.collection[name])
			? undefined
			: `Off for ${seo.isLocked ? 'this environment' : seo.site[name] ? 'the whole collection' : 'the whole site'}. This switch does not change that.`;
	const isCustom = $derived(chosen !== undefined || !isOn('seo_index') || !isOn('seo_follow'));
</script>

{#snippet toggle(handle: Toggle, label: string, note: string | undefined)}
	<div>
		<label class="flex w-fit cursor-pointer items-center gap-2" for="field-{handle}">
			<Switch
				id="field-{handle}"
				bind:checked={() => isOn(handle), (on) => turn(handle, on)}
				disabled={readonly}
				aria-describedby={note ? `${id}-${handle}` : undefined}
			/>
			{label}
		</label>
		{#if note}<p id="{id}-{handle}" class="mt-2 text-muted-foreground">{note}</p>{/if}
	</div>
{/snippet}
{#snippet fold(label: string, name: string, isOpen: boolean, note: string, onclick: () => void)}
	<Disclosure open={isOpen} aria-controls="{id}-{name}" {onclick}>
		{label}
		{#if note}<span class="font-normal text-muted-foreground">· {note}</span>{/if}
	</Disclosure>
{/snippet}

<!-- Right under the section above, which has the line between the two. -->
<div class="-mt-6 border-b">
	<h2>
		{@render fold('Advanced', 'advanced', isShown, isCustom ? 'Custom' : '', () => {
			if (isShown) form.opened.delete(ADVANCED);
			else form.opened.add(ADVANCED);
		})}
	</h2>
	<div id="{id}-advanced" class="flex flex-col gap-5 pt-3 pb-5" hidden={!isShown}>
		<Field
			id="field-canonical"
			label="Canonical URL"
			error={kind === 'url' ? undefined : error}
			hint={!own && inherited && chosen ? `From ${form.originName}` : undefined}
		>
			{#snippet children(control)}
				<Select
					{...control}
					bind:value={() => kind, choose}
					options={[
						{ value: 'auto', label: 'Automatic' },
						{ value: 'entry', label: 'Another entry' },
						{ value: 'url', label: 'Custom URL' },
					]}
					disabled={readonly || !self}
				/>
			{/snippet}
		</Field>
		{#if kind === 'entry'}
			<Field id="{id}-entry" label="Entry">
				{#snippet children(control)}
					{#if readonly}
						<Input {...control} class="h-10" value={entryName} placeholder="Empty" readonly />
					{:else}
						<EntrySearch
							{...control}
							value={entry}
							label={entryName}
							locale={form.locale}
							links={['page', 'entry']}
							without={[self ?? '']}
							showCollection
							placeholder="Choose…"
							onchoose={chooseEntry}
						/>
					{/if}
				{/snippet}
			</Field>
		{:else if kind === 'url'}
			<Field id="{id}-url" label="Custom URL" {error}>
				{#snippet children(control)}
					<Input
						{...control}
						class="h-10"
						bind:value={
							() => url,
							(next: string) =>
								form.set('canonical', next.trim() ? [{ url: next.trim() }] : automatic())
						}
						placeholder="https://"
						inputmode="url"
						autocomplete="off"
						spellcheck={false}
						{readonly}
					/>
				{/snippet}
			</Field>
		{/if}
		{#if kind !== 'auto' && !readonly}
			<Button
				variant="outline"
				size="sm"
				class="self-start"
				onclick={() => {
					choose('auto');
					// The button is gone.
					document.getElementById('field-canonical')?.focus();
				}}
			>
				Use automatic URL
			</Button>
		{/if}
		{@render toggle('seo_index', 'Index this page', reason('index'))}
		{@render toggle('seo_follow', 'Follow links', reason('follow'))}
		{#if robots}
			<div class="border-t">
				<h3>
					{@render fold('Robots meta', 'robots', showsRobots, '', () => {
						showsRobots = !showsRobots;
					})}
				</h3>
				<p id="{id}-robots" class="pb-2 font-mono text-xs wrap-anywhere" hidden={!showsRobots}>
					{robots}
				</p>
			</div>
		{/if}
	</div>
</div>
