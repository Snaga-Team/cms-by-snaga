<script lang="ts" module>
	/** What the site shows while the field is empty, and where that comes from. */
	export interface Behind {
		text: string;
		source: string;
		/** For a picture of social networks. The text is its name then. */
		picture?: ComponentProps<typeof SocialImageInput>['behind'];
	}
</script>

<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import { assetUses } from '../../asset-types.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import { isRichText, textOf } from '../../rich-text.ts';
	import type { PropState } from '../../translated-page.ts';
	import type { FieldError } from '../api.ts';
	import type { SharedEditing } from './draft-form.svelte.ts';
	import { count, formatDate } from '../format.ts';
	import { same, showValue, type Names } from '../../merge.ts';
	import { isEmpty as isBlank } from '../../is-empty.ts';
	import Button from '../ui/Button.svelte';
	import EffectiveInput from '../ui/EffectiveInput.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import OutdatedNote from '../ui/OutdatedNote.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Switch from '../ui/Switch.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import { termIds } from '../../taxonomy.ts';
	import AssetsField from '../assets/AssetsField.svelte';
	import ColorField from './ColorField.svelte';
	import NestedFields from './NestedFields.svelte';
	import LinkField from './LinkField.svelte';
	import MenuField from '../navigation/MenuField.svelte';
	import CollectionField from './CollectionField.svelte';
	import CollectionTerms from './CollectionTerms.svelte';
	import OptionsField from './OptionsField.svelte';
	import RelatedField from './RelatedField.svelte';
	import SocialImageInput from '../seo/SocialImageInput.svelte';
	import TermsField from '../taxonomies/TermsField.svelte';

	interface Props {
		field: FieldDefinition;
		value: unknown;
		/** Name of the origin language, for a field that every translation takes from it. */
		lockedBy?: string | undefined;
		/** The origin changed after the translation. The parent knows what to do about it. */
		outdated?: Omit<ComponentProps<typeof OutdatedNote>, 'label' | 'readonly'> | undefined;
		/** Name of the origin language, for a translation. */
		originName?: string | undefined;
		/** Value of the origin locale. Shown while the translation is empty, never saved. */
		origin: unknown;
		/** For a value of an element, which has more states than a field of the form. */
		translation?: PropState | undefined;
		/** The original stands above the control already. */
		originAbove?: boolean;
		/** For a text that always has something behind it. The control shows it. */
		behind?: Behind | undefined;
		error?: string | undefined;
		/** All errors of the form, for fields that have others inside. */
		errors?: FieldError[];
		readonly: boolean;
		/** Set when others can edit this formatted text at the same time. */
		shared?: SharedEditing | undefined;
		class?: ComponentProps<typeof Field>['class'];
		names: Names;
		/** What only a field with files needs. */
		library: Pick<
			ComponentProps<typeof AssetsField>,
			'saved' | 'files' | 'locale' | 'originLocale' | 'seesLibrary' | 'onfiles'
		>;
		/** What only a field with terms needs. */
		taxonomies: Pick<
			ComponentProps<typeof TermsField>,
			'terms' | 'choices' | 'mayCreate' | 'locale' | 'onterm'
		>;
		/** What only a field with entries, people or a link needs. */
		related: Pick<
			ComponentProps<typeof RelatedField>,
			'entries' | 'onentries' | 'people' | 'forms'
		> &
			Pick<ComponentProps<typeof MenuField>, 'menus' | 'onmenu'> &
			Pick<ComponentProps<typeof CollectionField>, 'collections'> & {
				/** The one that the list around the property shows. */
				collection?: string | undefined;
			};
		/** The elements of a page: their values are fields of the form themselves. */
		composition?: Snippet<[{ id: string; 'aria-describedby': string | undefined }]>;
	}
	let {
		field,
		value = $bindable(),
		lockedBy,
		outdated,
		originName,
		origin,
		translation,
		originAbove = false,
		behind,
		error,
		errors = [],
		readonly,
		shared,
		class: className,
		names,
		library,
		taxonomies,
		related,
		composition,
	}: Props = $props();

	const text = $derived(value === undefined || value === null ? '' : String(value));
	const originText = $derived(typeof origin === 'string' ? origin : '');
	/** What a control of the browser takes. It cannot show anything else, so the message does. */
	const forms: Partial<Record<FieldDefinition['type'], [RegExp, string]>> = {
		date: [/^\d{4}-\d{2}-\d{2}$/, 'a date'],
		time: [/^\d{2}:\d{2}$/, 'a time'],
		datetime: [/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'a date and time'],
		number: [/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i, 'a number'],
	};
	const badValue = $derived.by(() => {
		const [form, thing] = forms[field.type] ?? [];
		if (
			form &&
			text !== '' &&
			!(form.test(text) && (field.type !== 'number' || typeof value === 'number'))
		) {
			return `The file has “${text}”, which is not ${thing}`;
		}
		if (field.type === 'taxonomy' && typeof value === 'string' && value !== '') {
			return `The file has “${value}”, which is not a term. Choose one`;
		}
		if (field.type === 'json' && text.trim() !== '') {
			try {
				JSON.parse(text);
			} catch {
				return 'This is not valid JSON yet';
			}
		}
		return undefined;
	});
	/** `12 of 60 characters`. */
	const length = $derived.by(() => {
		if (behind) {
			if (field.type === 'assets') return undefined;
			const { length } = [...(text || behind.text)];
			return length > 0 ? count(length, 'character') : undefined;
		}
		if (!('max_length' in field) || !field.max_length || readonly) return undefined;
		const { length } = [...(isRichText(value) ? textOf(value) : text)];
		return `${length} of ${count(field.max_length, 'character')}`;
	});
	const bounds = $derived(
		('min' in field || 'max' in field) &&
			(field.type === 'checkboxes' ||
				field.type === 'entries' ||
				field.type === 'users' ||
				field.type === 'forms' ||
				field.type === 'repeater' ||
				(field.type === 'select' && field.multiple)) &&
			field.max !== 1
			? [field.min && `At least ${field.min}`, field.max && `At most ${field.max}`]
					.filter(Boolean)
					.join(', ')
			: undefined,
	);
	const originTerms = $derived(
		(field.type === 'taxonomy' ? termIds(origin) : [])
			.map((id) => taxonomies.terms[id]?.name ?? 'a missing term')
			.join(', '),
	);
	/** Controls that cannot show the origin as a placeholder say it under the field. */
	const originHint = $derived.by(() => {
		if (field.type === 'instructions' || field.type === 'divider' || originAbove || behind)
			return undefined;
		if (field.type === 'date' && !text && originText) return `Original: ${formatDate(originText)}`;
		if (field.type === 'toggle' && value === undefined && typeof origin === 'boolean') {
			return `Original: ${origin ? 'on' : 'off'}`;
		}
		if (field.type === 'group' || field.type === 'repeater') {
			// Those who may edit see it in the fields or can copy it.
			if (originName && !isBlank(value))
				return `Translated as a whole: nothing here comes from ${originName}`;
			if (!readonly || isBlank(origin)) return undefined;
		}
		const originFiles = field.type === 'assets' ? assetUses(origin) : [];
		if (originFiles.length > 0 && assetUses(value).length === 0) {
			const names = originFiles.map(({ asset }) => library.files[asset]?.name ?? 'a missing file');
			return `Original: ${names.join(', ')}`;
		}
		const isInControl =
			field.type === 'taxonomy' &&
			(field.max === 1 || field.display === 'select') &&
			!readonly &&
			taxonomies.choices?.[field.taxonomy];
		if (originTerms && !isInControl && termIds(value).length === 0)
			return `Original: ${originTerms}`;
		const isShown = ['text', 'textarea', 'code', 'json', 'toggle', 'assets', 'taxonomy', 'date'];
		if (isShown.includes(field.type) || (field.type === 'select' && !field.multiple)) {
			return undefined;
		}
		if (field.type === 'visual_editor') {
			return isBlank(value) && !isBlank(origin) ? `Shown as in ${originName}` : undefined;
		}
		if (field.type === 'color' && field.custom !== false) return undefined;
		if (!isBlank(value) || isBlank(origin)) return undefined;
		const shown = showValue(origin, names).replaceAll('\n', ', ');
		return `Original: ${shown.length > 160 ? `${shown.slice(0, 160)}…` : shown}`;
	});
	const lockedHint = $derived(lockedBy && `The same in all locales. Edit it in ${lockedBy}.`);
	const isEmpty = $derived(same(value, undefined));
	const mark = $derived.by(() => {
		if (lockedBy) return { text: `${lockedBy} only`, tone: 'muted' as const };
		if (outdated && !outdated.kept) return { text: 'Outdated', tone: 'warning' as const };
		if (behind) {
			if (isEmpty && !behind.text) return undefined;
			const mark = isEmpty ? `Inherited · ${behind.source}` : 'Custom';
			return { text: mark, tone: 'muted' as const };
		}
		if (translation === 'inherited') return { text: 'Inherited', tone: 'muted' as const };
		if (translation === 'missing') return { text: 'Missing', tone: 'muted' as const };
		if (translation === undefined && isEmpty && !same(origin, undefined))
			return { text: 'Missing', tone: 'muted' as const };
		return undefined;
	});
	const hint = $derived(
		[field.instructions, bounds, length, lockedHint, originHint].filter(Boolean).join(' · '),
	);
	const placeholder = $derived(originText || field.placeholder);
	const typedNumber = (next: unknown) => (typeof next === 'number' ? next : undefined);
</script>

{#if field.type === 'divider'}
	<hr class={className} />
{:else if field.type === 'instructions'}
	<div class={className}>
		<p class="font-medium">{field.label}</p>
		{#if field.instructions}
			<p class="mt-1 whitespace-pre-line text-muted-foreground">{field.instructions}</p>
		{/if}
	</div>
{:else}
	<Field
		id="field-{field.handle}"
		label={field.label}
		required={field.required}
		{hint}
		{mark}
		error={error ?? badValue}
		class={className}
	>
		{#snippet children(control)}
			{#if outdated}
				<OutdatedNote label={field.label} {readonly} {...outdated} />
			{/if}
			{#if behind && (field.type === 'text' || field.type === 'textarea')}
				<EffectiveInput
					{...control}
					class="h-10"
					isLong={field.type === 'textarea'}
					bind:value={() => text, (next) => (value = next)}
					behind={behind.text}
					{readonly}
				/>
				{#if !isEmpty && !readonly}
					<Button
						variant="outline"
						size="sm"
						class="self-start"
						aria-label="Reset {field.label}"
						onclick={() => {
							value = undefined;
							// The button is gone.
							document.getElementById(control.id)?.focus();
						}}
					>
						Reset
					</Button>
				{/if}
			{:else if behind && field.type === 'assets'}
				<SocialImageInput
					label={field.label}
					bind:value
					behind={behind.picture}
					{control}
					{readonly}
					files={library.files}
					seesLibrary={library.seesLibrary}
					onfiles={library.onfiles}
				/>
			{:else if field.type === 'text'}
				<Input
					{...control}
					class="h-10"
					bind:value={() => text, (next) => (value = next)}
					{placeholder}
					{readonly}
					autocomplete="off"
					inputmode={({ email: 'email', url: 'url', phone: 'tel' } as const)[field.format!]}
				/>
			{:else if field.type === 'textarea'}
				<Textarea
					{...control}
					style={field.rows ? `min-height: calc(${field.rows}lh + 1rem)` : undefined}
					bind:value={() => text, (next) => (value = next)}
					{placeholder}
					{readonly}
				/>
			{:else if field.type === 'date'}
				<Input
					{...control}
					type="date"
					class="h-10"
					min={field.min}
					max={field.max}
					bind:value={() => text, (next) => (value = next)}
					{readonly}
				/>
			{:else if field.type === 'time'}
				<Input
					{...control}
					type="time"
					class="h-10"
					min={field.min}
					max={field.max}
					step={field.step && field.step * 60}
					bind:value={() => text, (next) => (value = next)}
					{readonly}
				/>
			{:else if field.type === 'datetime'}
				<Input
					{...control}
					type="datetime-local"
					class="h-10"
					min={field.min}
					max={field.max}
					step={field.step && field.step * 60}
					bind:value={() => text, (next) => (value = next)}
					{readonly}
				/>
			{:else if field.type === 'number'}
				<Input
					{...control}
					type="number"
					class="h-10"
					min={field.min}
					max={field.max}
					step={field.step ?? (field.integer ? 1 : 'any')}
					bind:value={
						() => (typeof value === 'number' ? value : ''), (next) => (value = typedNumber(next))
					}
					{placeholder}
					{readonly}
				/>
			{:else if field.type === 'toggle'}
				<div class="flex min-h-10 items-center gap-2">
					<Switch
						{...control}
						bind:checked={() => value === true, (next) => (value = next)}
						disabled={readonly}
					/>
					{#if field.on_label || field.off_label}
						<span class="text-muted-foreground" aria-hidden="true">
							{value === true ? (field.on_label ?? 'On') : (field.off_label ?? 'Off')}
						</span>
					{/if}
				</div>
				{#if originName && !readonly && !isEmpty && !outdated}
					<!-- Off is a value too, so the switch alone cannot give the field back. -->
					<Button
						variant="outline"
						size="sm"
						class="self-start"
						aria-label="Use {originName} for {field.label}"
						onclick={() => (value = undefined)}
					>
						Use {originName}
					</Button>
				{/if}
			{:else if field.type === 'select' && field.multiple}
				{const chosen = $derived(
					Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [],
				)}
				<MultiSelect
					{...control}
					class="h-10!"
					bind:value={() => chosen, (next) => (value = next.length > 0 ? next : undefined)}
					options={[
						...field.options,
						...chosen
							.filter((item) => !field.options.some((option) => option.value === item))
							.map((item) => ({ value: item, label: item })),
					]}
					placeholder={field.placeholder}
					disabled={readonly}
				/>
			{:else if field.type === 'radio' || field.type === 'checkboxes'}
				<OptionsField {field} bind:value {control} {readonly} />
			{:else if field.type === 'select'}
				<Select
					{...control}
					class="h-10!"
					bind:value={() => text, (next) => (value = next)}
					options={field.options}
					placeholder={field.options.find((option) => option.value === origin)?.label ??
						field.placeholder}
					emptyLabel="None"
					disabled={readonly}
				/>
			{:else if field.type === 'group' || field.type === 'repeater'}
				<NestedFields
					{field}
					bind:value
					{origin}
					{originName}
					{errors}
					{control}
					{readonly}
					{names}
					{library}
					{taxonomies}
					{related}
				/>
			{:else if field.type === 'assets'}
				<AssetsField {field} bind:value {control} {readonly} {...library} />
			{:else if field.type === 'taxonomy'}
				<TermsField
					{field}
					bind:value
					{control}
					{readonly}
					placeholder={originTerms || undefined}
					{...taxonomies}
				/>
			{:else if field.type === 'entries' || field.type === 'users' || field.type === 'forms'}
				<RelatedField
					{field}
					bind:value
					{control}
					{readonly}
					{names}
					entries={related.entries}
					onentries={related.onentries}
					locale={library.locale}
					people={related.people}
					forms={related.forms}
				/>
			{:else if field.type === 'menu'}
				<MenuField bind:value {control} {readonly} menus={related.menus} onmenu={related.onmenu} />
			{:else if field.type === 'collection'}
				<CollectionField bind:value {control} {readonly} collections={related.collections} />
			{:else if field.type === 'collection_terms'}
				<CollectionTerms
					{field}
					bind:value
					{control}
					{readonly}
					collection={related.collections.find(({ handle }) => handle === related.collection)}
					{...taxonomies}
				/>
			{:else if field.type === 'link'}
				<LinkField
					{field}
					bind:value
					{control}
					{readonly}
					{names}
					locale={library.locale}
					onentries={related.onentries}
					terms={taxonomies.choices}
					files={library.files}
					seesLibrary={library.seesLibrary}
					onfiles={library.onfiles}
				/>
			{:else if field.type === 'color'}
				<ColorField {field} bind:value {control} {readonly} placeholder={originText} />
			{:else if field.type === 'rich_text'}
				<!-- The editor is large, and most forms do not need it. -->
				{#await import('./RichTextEditor.svelte')}
					<Skeleton class="h-40 w-full" />
				{:then { default: RichTextEditor }}
					<RichTextEditor {field} bind:value {control} {readonly} {shared} {library} />
				{:catch}
					<p class="text-danger-text">The editor did not load. Open the page again.</p>
				{/await}
			{:else if field.type === 'code' || field.type === 'json'}
				<Textarea
					{...control}
					class="min-h-40 font-mono text-xs"
					bind:value={() => text, (next) => (value = next)}
					{placeholder}
					{readonly}
					spellcheck={false}
					autocapitalize="off"
				/>
			{:else if field.type === 'visual_editor'}
				{@render composition?.(control)}
			{:else if field.type === 'unsupported'}
				<Textarea
					{...control}
					class="font-mono text-xs"
					value={value === undefined ? '' : JSON.stringify(value, null, 2)}
					placeholder="Empty"
					readonly
				/>
				<p class="text-muted-foreground">
					This version cannot edit fields of type “{field.originalType}”. The value stays as it is.
				</p>
			{/if}
		{/snippet}
	</Field>
{/if}
