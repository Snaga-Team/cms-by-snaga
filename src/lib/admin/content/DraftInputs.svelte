<script lang="ts">
	import type { DraftForm } from './draft-form.svelte.ts';
	import { spanOf } from '../spans.ts';
	import { partsOf } from '../../composition.ts';
	import { collectionHandles } from '../../relations.ts';
	import { showValue } from '../../merge.ts';
	import { isEmpty } from '../../is-empty.ts';
	import { hasWords } from '../../translated-page.ts';
	import type { FieldState } from '../../conditions.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { Snippet } from 'svelte';
	import type { EditorField } from '../visual/elements.ts';
	import CompositionField from '../visual/CompositionField.svelte';
	import EntryField, { type Behind } from './EntryField.svelte';
	import PeopleAt from '../visual/PeopleAt.svelte';
	import TranslatedProp from '../visual/TranslatedProp.svelte';

	/** Controls for fields of the draft. */
	interface Props {
		form: DraftForm;
		fields: Field[];
		originLocale: string;
		seesLibrary: boolean;
		mayCreateTerms: boolean;
		/** For fields of an element, whose handles are paths such as `editor.hero.text`. */
		states?: ReadonlyMap<string, FieldState>;
		readonly?: boolean;
		behind?: (field: Field) => Behind | undefined;
		/** Bindings of properties. `card` takes the place of one that is bound, `input` edits its own value. */
		bindings?: {
			isBound: (field: Field) => boolean;
			card: Snippet<[field: Field, input: Snippet<[Field]>]>;
			button: Snippet<[Field]>;
		};
	}
	let {
		form,
		fields,
		originLocale,
		seesLibrary,
		mayCreateTerms,
		states,
		readonly = false,
		behind,
		bindings,
	}: Props = $props();
	const { isTranslation, originName, locale, mayEdit } = $derived(form);
	/** Named by its path: a value of an element. */
	const isLocked = (field: Field) =>
		states ? form.isOriginOnly(field.handle) : form.isLocked(field);
	const stateOf = ({ handle }: Field) => {
		const { field, id, prop } = partsOf(handle);
		const all = states && form.translated.get(`${field}.${id}`);
		return all?.find((one) => one.field.handle === prop)?.state;
	};
	/** The collection of the list that the property belongs to. */
	function collectionBeside({ type, handle }: Field) {
		if (type !== 'collection_terms') return undefined;
		const { field, id } = partsOf(handle);
		const path = id === undefined ? 'collection' : `${field}.${id}.collection`;
		return collectionHandles(form.read(path, form.shown))[0];
	}
	const isFixed = (field: Field) =>
		readonly ||
		!mayEdit ||
		!form.ready ||
		isLocked(field) ||
		(states ?? form.states).get(field.handle)?.readonly === true;
</script>

<div class="@container">
	<div class="grid grid-cols-12 gap-x-4 gap-y-6">
		{#each fields as field (field.handle)}
			<div class={['relative col-span-12', spanOf(field)]}>
				<PeopleAt
					path={field.handle}
					class={['absolute top-0 z-1', bindings ? 'right-8' : 'right-0']}
				/>
				{#if bindings?.isBound(field)}{@render bindings.card(field, input)}{:else}
					{@render bindings?.button(field)}
					{#if states && isTranslation && hasWords(field) && !isLocked(field) && !isEmpty(form.originAt(field.handle))}
						<TranslatedProp {form} {field} {originLocale} readonly={isFixed(field)}>
							{@render input(field)}
						</TranslatedProp>
					{:else}
						{@render input(field)}
					{/if}
				{/if}
			</div>
		{/each}
	</div>
</div>

{#snippet input(field: Field)}
	{const state = $derived((states ?? form.states).get(field.handle))}
	<EntryField
		field={{ ...field, required: !bindings?.isBound(field) && (state?.required ?? field.required) }}
		bind:value={
			() =>
				isLocked(field)
					? form.originAt(field.handle)
					: form.read(field.handle, readonly ? form.shown : form.values),
			(next) => form.set(field.handle, next)
		}
		origin={isLocked(field) ? undefined : form.originAt(field.handle)}
		originName={isTranslation && (!states || form.follows(partsOf(field.handle).field))
			? originName
			: undefined}
		translation={stateOf(field)}
		behind={behind?.(field)}
		originAbove={states !== undefined && hasWords(field)}
		lockedBy={isLocked(field) ? originName : undefined}
		outdated={form.isOutdated(field.handle)
			? {
					originName,
					before: showValue(form.stored.outdated[field.handle], form.names),
					now: showValue(form.originAt(field.handle), form.names),
					kept: field.handle in form.kept,
					onkeep: (on) => form.keep(field.handle, on),
					oninherit: () => form.inherit(field.handle),
				}
			: undefined}
		error={form.errors.find((error) => error.handle === field.handle)?.message}
		errors={form.errors}
		readonly={isFixed(field)}
		shared={isLocked(field) ? undefined : form.sharedText(field.handle)}
		names={form.names}
		library={{
			saved: isLocked(field) ? form.originAt(field.handle) : form.read(field.handle, form.base),
			files: form.files,
			locale,
			originLocale,
			seesLibrary,
			onfiles: form.learnFiles,
		}}
		taxonomies={{
			terms: form.terms,
			choices: form.choices,
			mayCreate: mayCreateTerms,
			locale,
			onterm: form.addTerm,
		}}
		related={{
			entries: form.entryChoices,
			onentries: form.learnEntries,
			people: form.peopleChoices,
			forms: form.formChoices,
			menus: form.menuChoices,
			collections: form.collectionChoices,
			collection: collectionBeside(field),
			onmenu: form.editMenu,
		}}
	>
		{#snippet composition(control)}
			<CompositionField
				{form}
				field={field as EditorField}
				{control}
				{readonly}
				{originLocale}
				{seesLibrary}
				{mayCreateTerms}
			/>
		{/snippet}
	</EntryField>
{/snippet}
