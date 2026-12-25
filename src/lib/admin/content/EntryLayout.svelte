<script lang="ts">
	import type { LayoutChoices } from '../../server/templates/templates-types.ts';
	import type { DraftForm } from './draft-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/** How the site shows the entry. The choice is part of the draft, and Body does not depend on it. */
	interface Props {
		form: DraftForm;
		layouts: LayoutChoices;
		thing: string;
	}
	let { form, layouts, thing }: Props = $props();
	const id = $props.id();
	const DEFAULT = 'default';

	const textOf = (handle: string) => {
		const value = form.shown[handle];
		return typeof value === 'string' ? value : '';
	};
	const fieldOf = (handle: string) => form.fields.find((one) => one.handle === handle);
	const errorOf = (handle: string) => form.errors.find((one) => one.handle === handle)?.message;
	const isReadonly = (handle: string) => {
		const field = fieldOf(handle);
		return !form.mayEdit || !form.ready || !field || form.isLocked(field);
	};
	const nameOf = (handle: string | undefined) =>
		layouts.templates.find((one) => one.handle === handle)?.title ?? handle;

	/** Only a page can have a template of its own. */
	const mayChoose = $derived(fieldOf('template') !== undefined);
	const handle = $derived((mayChoose && textOf('template')) || layouts.own);
	const template = $derived(layouts.templates.find((one) => one.handle === handle));
	const layout = $derived(textOf('layout'));
	const isOwn = $derived(layout !== '' && layout !== DEFAULT);
	const variants = $derived(
		(template?.variants ?? []).map(({ handle, title }) => ({ value: handle, label: title })),
	);
	const isShown = $derived(
		mayChoose ? layouts.templates.length > 0 || handle !== undefined : handle !== undefined,
	);
	const isLocked = $derived(form.isTranslation);

	function setTemplate(next: string) {
		// The layouts of another template are other ones.
		if (layout) form.set('layout', undefined);
		form.set('template', next || undefined);
	}
</script>

{#if isShown}
	<div class="mt-4 flex flex-col gap-4">
		{#if mayChoose}
			<Field id="{id}-template" label="Template" error={errorOf('template')}>
				{#snippet children(control)}
					<Select
						{...control}
						value={textOf('template')}
						disabled={isReadonly('template')}
						emptyLabel={layouts.own ? `As in Pages · ${nameOf(layouts.own)}` : 'None'}
						placeholder={layouts.own ? `As in Pages · ${nameOf(layouts.own)}` : 'None'}
						options={layouts.templates.map(({ handle, title }) => ({
							value: handle,
							label: title,
						}))}
						onchange={setTemplate}
					/>
				{/snippet}
			</Field>
		{:else}
			<div class="flex items-center justify-between gap-4">
				<span class="text-muted-foreground">Template</span>
				<span class="truncate">{template ? `${template.title} / Body` : 'Not published'}</span>
			</div>
		{/if}
		{#if variants.length > 1 || isOwn}
			<Field
				id="{id}-layout"
				label="Layout"
				error={errorOf('layout')}
				hint={isLocked
					? `The same in all locales. Edit it in ${form.originName}.`
					: `Only this ${thing} changes. Body keeps all blocks.`}
			>
				{#snippet children(control)}
					<Select
						{...control}
						value={layout || DEFAULT}
						disabled={isReadonly('layout')}
						options={variants}
						onchange={(next) => form.set('layout', next === DEFAULT ? undefined : next)}
					/>
				{/snippet}
			</Field>
			{#if isOwn && !isReadonly('layout')}
				<Button
					variant="outline"
					class="self-start"
					onclick={() => {
						form.set('layout', undefined);
						// The button is gone.
						document.getElementById(`${id}-layout`)?.focus();
					}}
				>
					Reset to Default
				</Button>
			{/if}
		{/if}
	</div>
{/if}
