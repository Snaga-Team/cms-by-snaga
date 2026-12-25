<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { seoHandles } from '../../field-types.ts';
	import type { PageSeo } from '../../server/content/content-types.ts';
	import type { TermForm, TermRow } from '../../server/taxonomies/taxonomies-types.ts';
	import { slugify } from '../../slug.ts';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { adoptTexts, editedTexts, flatTexts } from '../localized.ts';
	import type { Values } from '../../merge.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import EffectiveInput from '../ui/EffectiveInput.svelte';
	import Field from '../ui/Field.svelte';
	import SearchResult from '../ui/SearchResult.svelte';
	import Input from '../ui/Input.svelte';
	import OutdatedNote from '../ui/OutdatedNote.svelte';
	import LocaleTabs from '../ui/LocaleTabs.svelte';
	import PrefixedInput from '../ui/PrefixedInput.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import type { Behind } from '../content/EntryField.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';
	import { languageName } from '../../language-names.ts';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		taxonomy: TermForm;
		/** Undefined for a new one. */
		term?: TermRow;
		onsaved?: (term: TermRow) => void;
	}
	let { open = $bindable(), taxonomy, term, onsaved }: Props = $props();

	// The parent makes a new dialog for every opening.
	const { locales, fields } = initially(() => taxonomy);
	const origin = locales[0]!;
	const originName = languageName(origin);
	let locale = $state(origin);
	/** As the server last gave it, and with the edits of the person. Keys are `title.en`. */
	let base = $state.raw<Values>(initially(() => flatTexts(term?.texts ?? {})));
	let values = $state<Values>(initially(() => ({ ...base })));
	/** Texts of the origin that outdated translations were made from, with the same keys. */
	let former = $state.raw<Values>(initially(() => flatTexts(term?.outdated ?? {})));
	/** Keys of outdated translations that are still right. */
	let kept = $state.raw<string[]>([]);
	let seen = initially(() => term?.seen);
	let errors = $state.raw<Record<string, string>>({});
	let message = $state('');
	let conflict = $state(false);
	let busy = $state(false);
	let redirect = $state(true);
	/** The page of the term gets another address. */
	const moves = $derived(
		!!term && !!taxonomy.route && Object.keys(editedTexts(base, values)).includes('slug'),
	);

	function text(name: string, at: string): string {
		const value = String(values[`${name}.${at}`] ?? '');
		// A new term gets its slug from the title.
		if (!term && !value && name === 'slug' && at === origin) return slugify(text('title', origin));
		return value;
	}
	/** What the page says without texts of its own, by locale. It follows the texts of the form. */
	let seo = $state.raw<Record<string, PageSeo>>({});
	const found = $derived(seo[locale]);
	/** Undefined for any other field, and until the server has answered. */
	function behindOf(name: string): Behind | undefined {
		if (!found || !(name === 'meta_title' || name === 'meta_description')) return undefined;
		const inherited = locale === origin ? '' : text(name, origin);
		return inherited
			? { text: inherited, source: originName }
			: {
					text: found.general[name],
					source: found.sources[name] === 'owner' ? 'Taxonomy' : 'Site',
				};
	}
	$effect(() => {
		if (!taxonomy.route) return;
		const texts: Record<string, Record<string, string>> = {};
		for (const { handle } of fields) {
			if ((seoHandles as readonly string[]).includes(handle)) continue;
			texts[handle] = Object.fromEntries(locales.map((at) => [at, text(handle, at)]));
		}
		let isLate = false;
		const timer = setTimeout(async () => {
			const path = `taxonomies/${taxonomy.handle}/seo` as const;
			const result = await api('POST', path, { texts });
			if (result.ok && !isLate) seo = result.data;
		}, 300);
		return () => {
			isLate = true;
			clearTimeout(timer);
		};
	});
	const isFilled = (at: string) => fields.some(({ handle }) => text(handle, at).trim() !== '');

	const isOutdated = (name: string, at: string) =>
		`${name}.${at}` in former && text(name, at).trim() !== '';
	function keep(name: string, on: boolean) {
		const key = `${name}.${locale}`;
		kept = on ? [...kept, key] : kept.filter((other) => other !== key);
		void focusText(name);
	}
	/** After a button that is gone now. */
	async function focusText(name: string) {
		await tick();
		document.getElementById(`term-${name}`)?.focus();
	}

	async function showErrors(next: Record<string, string>) {
		errors = next;
		const [first] = Object.keys(next);
		if (!first) return;
		const [name, at] = first.split('.');
		if (at && locales.includes(at)) locale = at;
		await focusText(name!);
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const slug = text('slug', origin);
		const texts = editedTexts(base, { ...values, ...(slug && { [`slug.${origin}`]: slug }) });
		if (term && Object.keys(texts).length === 0 && kept.length === 0) {
			open = false;
			return;
		}
		const confirmed: Record<string, string[]> = {};
		for (const key of kept) {
			const [name, at] = key.split('.') as [string, string];
			(confirmed[name] ??= []).push(at);
		}
		busy = true;
		const path = `taxonomies/${taxonomy.handle}/terms` as const;
		const result = term
			? await api('PUT', `${path}/${term.key}`, {
					changes: texts,
					seen,
					confirmed,
					redirect,
				})
			: await api('POST', path, { texts });
		busy = false;
		if (result.ok) {
			toast.success(`${result.data.name} ${term ? 'saved' : 'created'}`);
			changes.taxonomies++;
			onsaved?.(result.data);
			// Last: the parent takes the props away with the dialog.
			open = false;
			return;
		}
		const { current } = (result.details ?? {}) as { current?: TermRow };
		conflict = !!current;
		if (current) {
			const theirs = flatTexts(current.texts);
			const merged = adoptTexts(base, $state.snapshot(values), theirs);
			base = theirs;
			values = merged.values;
			seen = current.seen;
			former = flatTexts(current.outdated);
			// The origin may be another one now.
			kept = [];
			message =
				'Someone else changed this term meanwhile. Their changes are here now. Check the texts and save again.';
			await showErrors(merged.clashes);
			return;
		}
		message = result.errors.length > 0 ? '' : result.message;
		await showErrors(
			Object.fromEntries(
				result.errors.map(({ handle, message }) => [
					handle.replace(/^(changes|texts)\./, ''),
					message,
				]),
			),
		);
	}
</script>

<Dialog bind:open title={term ? 'Edit term' : 'New term'}>
	<form id="term-form" onsubmit={save} novalidate>
		{#if message}
			<div class="mb-4">
				<Alert variant={conflict ? 'warning' : 'destructive'}>{message}</Alert>
			</div>
		{/if}
		<LocaleTabs
			{locales}
			bind:locale
			{isFilled}
			isOutdated={(at) =>
				fields.some(({ handle }) => isOutdated(handle, at) && !kept.includes(`${handle}.${at}`))}
		>
			<div class="flex flex-col gap-6">
				{#each fields as field (field.handle)}
					{const key = $derived(`${field.handle}.${locale}`)}
					{const set = (next: string | undefined) => (values[key] = next ?? '')}
					{const late = $derived(isOutdated(field.handle, locale))}
					{const inherited = $derived(locale === origin ? '' : text(field.handle, origin))}
					{const behind = $derived(behindOf(field.handle))}
					{#if field.handle === seoHandles[0]}
						<h3 class="border-t pt-6 text-base font-semibold">Search appearance</h3>
					{/if}
					<Field
						id="term-{field.handle}"
						label={field.label}
						mark={late && !kept.includes(key)
							? { text: 'Outdated', tone: 'warning' }
							: behind && (behind.text || text(field.handle, locale))
								? {
										text: text(field.handle, locale) ? 'Custom' : `Inherited · ${behind.source}`,
										tone: 'muted',
									}
								: undefined}
						error={errors[key]}
						hint={!behind && inherited && !text(field.handle, locale)
							? `Empty — uses ${origin.toUpperCase()}.`
							: field.instructions}
					>
						{#snippet children(control)}
							{#if late}
								<OutdatedNote
									label={field.label}
									{originName}
									before={String(former[key] || 'Empty')}
									now={inherited || 'Empty'}
									kept={kept.includes(key)}
									onkeep={(on) => keep(field.handle, on)}
									oninherit={() => {
										set('');
										void focusText(field.handle);
									}}
								/>
							{/if}
							{const shared = $derived({ ...control, lang: locale, placeholder: inherited })}
							{#if behind}
								<EffectiveInput
									{...control}
									lang={locale}
									isLong={field.long}
									bind:value={() => text(field.handle, locale), set}
									behind={behind.text}
								/>
								{#if text(field.handle, locale)}
									<Button
										variant="outline"
										size="sm"
										class="self-start"
										aria-label="Reset {field.label}"
										onclick={() => {
											set('');
											void focusText(field.handle);
										}}
									>
										Reset
									</Button>
								{/if}
							{:else if field.long}
								<Textarea {...shared} bind:value={() => text(field.handle, locale), set} />
							{:else if field.handle === 'slug'}
								<PrefixedInput
									{...shared}
									prefix={taxonomy.route &&
										`${taxonomy.prefixes[locale]}${taxonomy.route.replace('{slug}', '')}`}
									bind:value={() => text(field.handle, locale), set}
								/>
							{:else}
								<Input
									{...shared}
									data-autofocus={field.handle === 'title' || undefined}
									autocomplete="off"
									bind:value={() => text(field.handle, locale), set}
								/>
							{/if}
						{/snippet}
					</Field>
				{/each}
				{#if found}
					<SearchResult
						siteName={found.siteName}
						address={found.address}
						title={text('meta_title', locale) || behindOf('meta_title')!.text}
						description={text('meta_description', locale) || behindOf('meta_description')!.text}
					/>
				{/if}
			</div>
		</LocaleTabs>
		{#if moves}
			<div class="mt-6"><RedirectOption id="term-redirect" bind:checked={redirect} /></div>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="term-form" disabled={busy}>
			{term ? 'Save term' : 'Create term'}
		</Button>
	{/snippet}
</Dialog>
