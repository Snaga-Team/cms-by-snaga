<script lang="ts" module>
	import { isMenuUrl, MAX_LIMIT, type MenuItem } from '../../menu.ts';

	type Kind = 'link' | 'entry' | 'term' | 'url' | 'section' | 'group';
	export const kinds: Record<Kind, string> = {
		link: 'Link',
		entry: 'Entry',
		term: 'Term',
		url: 'URL',
		section: 'Section',
		group: 'Dynamic source',
	};
	export function kindOf({ entry, term, url, collection }: MenuItem): Kind {
		if (entry) return entry.startsWith('pages/') ? 'link' : 'entry';
		if (term) return 'term';
		if (collection) return 'group';
		return url === undefined ? 'section' : 'url';
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { fieldOf, partsOf } from '../../menu.ts';
	import type { MenuTarget } from '../../server/navigation/menus-types.ts';
	import type { MenuView, TargetChoices } from '../../server/navigation/menus-types.ts';
	import { api } from '../api.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LocaleTabs from '../ui/LocaleTabs.svelte';
	import SearchSelect, { type SearchResult } from '../ui/SearchSelect.svelte';
	import Select from '../ui/Select.svelte';
	import DraftInputs from '../content/DraftInputs.svelte';
	import { initially } from '../initially.ts';

	/**
	 * One item of a menu. Its texts are edited right in the draft, and the parent puts them back after
	 * Cancel. The parent makes a new dialog for every opening.
	 */
	interface Props {
		form: DraftForm;
		view: MenuView;
		item: MenuItem;
		isNew: boolean;
		/** The menu has a level for the entries of a group. */
		mayGroup: boolean;
		/** What the row says about the link. */
		linkText: string;
		/** Of the targets that are known already. */
		findTarget: (item: Pick<MenuItem, 'entry' | 'term'>) => MenuTarget | undefined;
		/** A target that was found by typing. */
		onlearn: (target: MenuTarget) => void;
		/** Handle of the field that gets the focus. */
		focus: string;
		isFilled: (locale: string) => boolean;
		isOutdated: (locale: string) => boolean;
		onsubmit: (item: MenuItem) => void;
		oncancel: () => void;
		/** Resolves when the draft is saved and the other locale opens, or when that failed. */
		onlocale: (item: MenuItem, locale: string) => Promise<void>;
	}
	let {
		form,
		view,
		item,
		isNew,
		mayGroup,
		linkText,
		findTarget,
		onlearn,
		focus,
		isFilled,
		isOutdated,
		onsubmit,
		oncancel,
		onlocale,
	}: Props = $props();

	const { id } = initially(() => item);
	let kind = $state<Kind>(initially(() => (isNew ? 'link' : kindOf(item))));
	let target = $state(initially(() => item.entry ?? item.term ?? ''));
	let url = $state(initially(() => item.url ?? ''));
	let source = $state(initially(() => item.collection ?? ''));
	let limit = $state(initially(() => String(item.limit ?? 3)));
	let switching = $state(false);

	const labelField = $derived(fieldOf(id, 'label'));
	const linkField = $derived(fieldOf(id, 'link'));
	const readonly = $derived(!form.mayEdit || form.isTranslation);
	const fields = $derived(
		view.itemFields.map((field) => ({ ...field, handle: fieldOf(id, field.handle) })),
	);
	const limitField = $derived(fieldOf(id, 'limit'));
	const errorOf = (name: string) => form.errors.find(({ handle }) => handle === name)?.message;
	const linkError = $derived(errorOf(linkField));
	const offered = $derived(
		(Object.keys(kinds) as Kind[]).filter(
			(name) => name === kind || name !== 'term' || view.hasTerms,
		),
	);
	const targetKind = $derived(kind === 'link' ? 'page' : (kind as MenuTarget['kind']));
	const current = $derived(findTarget(kind === 'term' ? { term: target } : { entry: target }));
	const nameOf = ({ kind, title, group }: MenuTarget) =>
		kind === 'page' ? title : `${group}: ${title}`;
	const noteOf = ({ address, isLive }: MenuTarget) =>
		[address && decodeURI(address), !isLive && 'not published'].filter(Boolean).join(' · ');
	const labelOf = (one: MenuTarget) => [nameOf(one), noteOf(one)].filter(Boolean).join(' · ');
	let offers: MenuTarget[] = [];

	async function findTargets(search: string): Promise<SearchResult> {
		const query = new URLSearchParams({ locale: form.locale, kind: targetKind, search });
		const result = await api('GET', `navigation/${view.handle}/targets?${query}`);
		if (!result.ok) return { failure: result.message };
		offers = result.data.targets;
		return {
			options: offers.map((one) => ({
				value: one.id,
				label: labelOf(one),
				title: nameOf(one),
				note: noteOf(one),
			})),
			more: result.data.more,
		};
	}
	const sources = $derived.by(() => {
		const options = view.sources.map(({ handle, title }) => ({
			value: handle,
			label: `Collection: ${title}`,
		}));
		const isKnown = !source || options.some(({ value }) => value === source);
		return isKnown
			? options
			: [{ value: source, label: 'A collection you cannot open' }, ...options];
	});

	function choose(name: Kind) {
		kind = name;
		target = '';
		form.errors = form.errors.filter(({ handle }) => handle !== linkField);
	}
	function pick(value: string) {
		const next = offers.find((other) => other.id === value);
		if (!next) return;
		const former = current?.title;
		onlearn(next);
		target = value;
		// The name of the page is the most likely label.
		const label = form.values[labelField];
		if (!label || label === former) form.values[labelField] = next.title;
	}

	/** Undefined when something is missing. */
	function read(): MenuItem | undefined {
		if (readonly) return item;
		const found: Record<string, string> = {};
		if (!form.values[labelField]) found[labelField] = 'Label is required';
		if ((kind === 'link' || kind === 'entry' || kind === 'term') && !target) {
			found[linkField] = `Choose ${{ link: 'a page', entry: 'an entry', term: 'a term' }[kind]}`;
		}
		if (kind === 'url' && !isMenuUrl(url.trim())) {
			found[linkField] = 'Use a web address, /path, #part, mailto: or tel:';
		}
		if (kind === 'group' && !source) found[linkField] = 'Choose a collection';
		const amount = Number(limit);
		if (kind === 'group' && !(Number.isInteger(amount) && amount >= 1 && amount <= MAX_LIMIT)) {
			found[limitField] = `Use a number from 1 to ${MAX_LIMIT}`;
		}
		form.errors = [
			...form.errors.filter(({ handle }) => partsOf(handle)?.[0] !== id),
			...Object.entries(found).map(([handle, message]) => ({ handle, message })),
		];
		const first = Object.keys(found)[0];
		if (first) {
			void tick().then(() => document.getElementById(`field-${first}`)?.focus());
			return undefined;
		}
		if (kind === 'group') return { id, collection: source, limit: amount };
		if (kind === 'url') return { id, url: url.trim() };
		if (kind === 'term') return { id, term: target };
		return kind === 'section' ? { id } : { id, entry: target };
	}
	function submit(event: SubmitEvent) {
		event.preventDefault();
		const next = read();
		if (next) onsubmit(next);
	}
	async function change(locale: string) {
		if (switching || locale === form.locale) return;
		const next = read();
		if (!next) return;
		switching = true;
		await onlocale(next, locale);
		switching = false;
	}
</script>

<Dialog
	bind:open={() => true, (open) => !open && !switching && oncancel()}
	title={isNew ? 'Add menu item' : form.mayEdit ? 'Edit menu item' : 'Menu item'}
	focus="field-{focus}"
>
	{#if isNew}
		{@render content()}
	{:else}
		<LocaleTabs
			locales={view.locales.map(({ locale }) => locale)}
			bind:locale={() => form.locale, (next) => void change(next)}
			{isFilled}
			{isOutdated}
		>
			{@render content()}
		</LocaleTabs>
	{/if}
	{#snippet footer()}
		<Button variant="outline" disabled={switching} onclick={oncancel}>
			{form.mayEdit ? 'Cancel' : 'Close'}
		</Button>
		{#if form.mayEdit}
			<Button type="submit" form="item-form" disabled={switching}>
				{isNew ? 'Add item' : 'Save'}
			</Button>
		{/if}
	{/snippet}
</Dialog>

{#snippet content()}
	<form id="item-form" class="flex flex-col gap-6" onsubmit={submit} novalidate>
		{#if form.failure}<Alert title="Your changes are not saved">{form.failure.message}</Alert>{/if}
		{#if !readonly}
			<fieldset>
				<legend class="mb-2 font-medium">Type</legend>
				<div class="flex flex-wrap gap-x-5 gap-y-2">
					{#each offered as name (name)}
						<label class="inline-flex items-center gap-2 has-disabled:text-muted-foreground">
							<input
								type="radio"
								name="item-type"
								value={name}
								checked={kind === name}
								disabled={name === 'group' && !mayGroup && kind !== 'group'}
								onchange={() => choose(name)}
								class="size-4 cursor-pointer appearance-none border border-input bg-background checked:border-3 checked:border-primary disabled:cursor-default disabled:opacity-50"
							/>
							{kinds[name]}
						</label>
					{/each}
				</div>
				{#if !mayGroup}
					<p class="mt-2 text-muted-foreground">
						A dynamic source needs a free level under it, and nothing inside.
					</p>
				{:else if kind === 'section'}
					<p class="mt-2 text-muted-foreground">
						A heading without a link. The site shows it when something is inside.
					</p>
				{/if}
			</fieldset>
		{/if}
		<DraftInputs
			{form}
			fields={fields.slice(0, 1)}
			originLocale={view.originLocale}
			seesLibrary={view.seesLibrary}
			mayCreateTerms={view.mayCreateTerms}
		/>
		{#if readonly}
			<Field
				id="field-{linkField}"
				label="Link"
				hint={form.isTranslation
					? `The same in all locales. Edit it in ${form.originName}.`
					: undefined}
			>
				{#snippet children(control)}<Input {...control} value={linkText} readonly />{/snippet}
			</Field>
		{:else if kind === 'url'}
			<Field id="field-{linkField}" label="URL" error={linkError}>
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={url}
						inputmode="url"
						placeholder="https://"
						autocomplete="off"
						spellcheck={false}
					/>
				{/snippet}
			</Field>
		{:else if kind === 'group'}
			<Field id="field-{linkField}" label="Source" error={linkError}>
				{#snippet children(control)}
					<Select {...control} bind:value={source} options={sources} />
				{/snippet}
			</Field>
			<Field id="item-sort" label="Sort" hint="Entries without a date go last.">
				{#snippet children(control)}
					<Input {...control} value="Date, newest first" readonly />
				{/snippet}
			</Field>
			<Field id="field-{limitField}" label="Limit" error={errorOf(limitField)}>
				{#snippet children(control)}
					<Input
						{...control}
						type="number"
						min="1"
						max={MAX_LIMIT}
						bind:value={() => limit, (next) => (limit = String(next ?? ''))}
					/>
				{/snippet}
			</Field>
		{:else if kind !== 'section'}
			<Field
				id="field-{linkField}"
				label={kind === 'link' ? 'Page' : kinds[kind]}
				hint="The link follows its address."
				error={linkError}
			>
				{#snippet children(control)}
					{#key targetKind}
						<SearchSelect
							{...control}
							value={target}
							label={!target ? '' : current ? labelOf(current) : linkText}
							placeholder="Type to search…"
							empty="Nothing matches"
							find={findTargets}
							onchoose={pick}
						/>
					{/key}
				{/snippet}
			</Field>
		{:else if linkError}
			<Alert>{linkError}</Alert>
		{/if}
		{#if fields.length > 1}
			<DraftInputs
				{form}
				fields={fields.slice(1)}
				originLocale={view.originLocale}
				seesLibrary={view.seesLibrary}
				mayCreateTerms={view.mayCreateTerms}
			/>
		{/if}
	</form>
{/snippet}
