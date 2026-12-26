<script lang="ts">
	import Asterisk from '@lucide/svelte/icons/asterisk';
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Globe from '@lucide/svelte/icons/globe';
	import LinkIcon from '@lucide/svelte/icons/link';
	import Lock from '@lucide/svelte/icons/lock';
	import Plus from '@lucide/svelte/icons/plus';
	import Split from '@lucide/svelte/icons/split';
	import { labelOf, type RawField } from '../../blueprint-draft.ts';
	import { infoOf, widthOf } from '../../field-types.ts';
	import {
		cardsIn,
		FLAT,
		moveSection,
		removeSection,
		sectionProblem,
		type Card,
	} from './blueprint-edit.ts';
	import CanvasCard from '../builder-parts/CanvasCard.svelte';
	import { placeUnder } from '../builder-parts/card-place.ts';
	import InsertMark from '../builder-parts/InsertMark.svelte';
	import MoveNotes from '../builder-parts/MoveNotes.svelte';
	import type { Builder } from './builder.svelte.ts';
	import { iconOf } from './field-icons.ts';
	import { spanOf } from '../spans.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Surface from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';

	/** Sections of the open tab with their fields as cards. */
	interface Props {
		builder: Builder;
		onadd: (section: string) => void;
		onsend: (section: string) => void;
		oninsert: (section: string) => void;
	}
	let { builder, onadd, onsend, oninsert }: Props = $props();
	const { sections, layout, view, mayEdit, moving, selected } = $derived(builder);

	const isChosen = (key: string) => selected?.kind === 'fields' && selected.keys.includes(key);
	const nameOf = (key: string | undefined) => {
		const card = layout.cards.find((one) => one.key === key);
		return card && labelOf(card.field);
	};
	/** Nested values are translated together with the field of the entry that they are in. */
	const isLocalizable = ({ localizable, type }: RawField) =>
		!view.isInside && localizable !== false && infoOf(type)?.hasValue !== false;
	const flagsOf = (card: Card) =>
		[
			infoOf(card.field.type)?.label ?? `Unknown type ${card.field.type}`,
			builder.isSystem(card) && 'protected',
			(card.field.required || builder.isSystem(card)) && 'required',
			isLocalizable(card.field) && 'localizable',
			card.field.conditions?.length && 'has conditions',
			card.field.fieldset !== undefined && 'linked fieldset',
			card.field.visibility === 'hidden' && 'hidden',
			card.field.visibility === 'readonly' && 'read only',
			builder.hasError(card) && 'needs attention',
		]
			.filter(Boolean)
			.join(', ');

	function ondragover(event: DragEvent, section: string) {
		if (!moving || moving.byKeyboard) return;
		event.preventDefault();
		const cards = cardsIn(layout, section).filter(({ key }) => !moving.keys.includes(key));
		const place = placeUnder(
			event,
			cards.map(({ key }) => key),
		);
		if (place === 'mark') return;
		if (place !== 'beside') return builder.aim(section, place.before);
		// Under all cards of the section, not in a gap between them.
		const list = (event.currentTarget as HTMLElement).querySelector('ul');
		if (!list || event.clientY > list.getBoundingClientRect().bottom) {
			builder.aim(section, undefined);
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<Surface
	padding={4}
	id="canvas"
	role="group"
	aria-label="Fields"
	tabindex={-1}
	class="@container relative min-w-0 flex-[1_1_30rem] outline-none"
	onclick={(event) => {
		// A press beside the cards clears the selection.
		if (!(event.target as Element).closest('li, button, a')) builder.clear();
	}}
>
	<Corners />
	<MoveNotes spoken={builder.spoken} />
	{#if sections.length === 0}
		<div class="flex flex-col items-center gap-3 py-10">
			<p class="text-muted-foreground">This tab has no sections yet.</p>
			{#if mayEdit}
				<Button variant="outline" onclick={() => builder.newSection(builder.tab)}>
					Add section
				</Button>
			{/if}
		</div>
	{/if}
	{#each sections as section, index (section.handle)}
		{const cards = $derived(cardsIn(layout, section.handle))}
		{const error = $derived(builder.sectionError(section.handle))}
		<section
			aria-label={section.label}
			class="not-first-of-type:mt-6"
			ondragover={(event) => ondragover(event, section.handle)}
			ondrop={(event) => {
				event.preventDefault();
				builder.drop();
			}}
		>
			<div class="mb-2 flex min-h-8 items-center justify-between gap-2">
				{#if section.handle === FLAT}
					<Caption as="h2" tracked>
						{section.label}
					</Caption>
				{:else}
					<h2 class="min-w-0">
						<button
							type="button"
							aria-pressed={selected?.kind === 'section' && selected.handle === section.handle}
							class="flex min-h-7 cursor-pointer items-center gap-2 font-mono text-xs tracking-wide text-muted-foreground uppercase hover:text-foreground aria-pressed:text-primary-text"
							onclick={() => (builder.selected = { kind: 'section', handle: section.handle })}
						>
							<span class="truncate">{section.label || 'No name'}</span>
							{#if section.conditions?.length}
								<Split class="size-3.5" aria-label="has conditions" />
							{/if}
							{#if error}<CircleAlert class="size-4 text-danger-text" aria-label={error} />{/if}
						</button>
					</h2>
					{#if mayEdit}
						{const stuck = $derived(sectionProblem(layout, section.handle, 'remove'))}
						<ActionsMenu label="Actions for section {section.label}" size="icon-sm">
							<MenuItem
								onSelect={() => {
									builder.selected = { kind: 'section', handle: section.handle };
									void builder.focusSetting('section-label');
								}}
							>
								Edit section
							</MenuItem>
							<MenuItem
								disabled={index === 0}
								onSelect={() => (builder.layout = moveSection(layout, section.handle, -1))}
							>
								Move up
							</MenuItem>
							<MenuItem
								disabled={index === sections.length - 1}
								onSelect={() => (builder.layout = moveSection(layout, section.handle, 1))}
							>
								Move down
							</MenuItem>
							<MenuItem
								disabled={layout.tabs.length < 2 ||
									sectionProblem(layout, section.handle, 'move') !== undefined}
								onSelect={() => onsend(section.handle)}
							>
								Move to another tab
							</MenuItem>
							<MenuItem
								danger
								disabled={stuck !== undefined}
								onSelect={() => {
									builder.layout = removeSection(layout, section.handle);
									builder.clear();
								}}
							>
								Delete section
							</MenuItem>
							{#if stuck}<p class="max-w-56 px-1.5 py-1 text-xs text-muted-foreground">
									{stuck}
								</p>{/if}
						</ActionsMenu>
					{/if}
				{/if}
			</div>
			<ul class="grid grid-cols-12 gap-x-3 gap-y-2">
				{#each cards as card (card.key)}
					{const { field, key } = $derived(card)}
					{const width = $derived(widthOf(field as Parameters<typeof widthOf>[0]))}
					{const hasError = $derived(builder.hasError(card))}
					{#if moving?.section === section.handle && moving.before === key}
						<InsertMark before={nameOf(key)} />
					{/if}
					<CanvasCard
						{key}
						name={labelOf(field)}
						title={labelOf(field)}
						handle={field.handle}
						flags={flagsOf(card)}
						{width}
						span={spanOf({ width, type: field.type } as Parameters<typeof spanOf>[0])}
						icon={builder.isSystem(card) ? Lock : iconOf(field.type)}
						chosen={isChosen(key)}
						lifted={moving?.keys.includes(key) === true}
						{mayEdit}
						{moving}
						onpick={(byKeyboard) => builder.pick(card, byKeyboard)}
						onstep={(by) => builder.step(by)}
						ondrop={() => builder.drop()}
						oncancel={builder.cancelMove}
						onrefocus={() => document.getElementById(`move-${key}`)?.focus()}
						onchoose={(event) => builder.choose(key, event)}
					>
						{#snippet marks()}
							{#if hasError}<CircleAlert class="text-danger-text" />{/if}
							{#if field.visibility === 'hidden'}<EyeOff />{/if}
							{#if field.required || builder.isSystem(card)}<Asterisk />{/if}
							{#if isLocalizable(field)}
								<Globe />
							{/if}
							{#if field.conditions?.length}<Split />{/if}
							{#if field.fieldset !== undefined}<LinkIcon />{/if}
						{/snippet}
					</CanvasCard>
				{/each}
				{#if moving?.section === section.handle && moving.before === undefined}
					<InsertMark />
				{/if}
			</ul>
			{#if cards.length === 0 && !moving}
				<p class="py-2 text-muted-foreground">No fields yet.</p>
			{/if}
			{#if mayEdit}
				<div class="mt-2 flex flex-wrap gap-1">
					<Button variant="ghost" onclick={() => onadd(section.handle)}>
						<Plus aria-hidden="true" />
						Add field
					</Button>
					{#if view.area !== 'taxonomies'}
						<Button variant="ghost" onclick={() => oninsert(section.handle)}>
							<LinkIcon aria-hidden="true" />
							Insert fieldset
						</Button>
					{/if}
				</div>
			{/if}
		</section>
	{/each}
</Surface>
