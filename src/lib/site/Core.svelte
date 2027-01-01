<script lang="ts" module>
	const names = [
		...['section', 'container', 'div', 'row', 'column', 'grid'],
		...['heading', 'paragraph', 'text', 'rich_text', 'list', 'blockquote'],
		...['button', 'link', 'link_block', 'divider', 'spacer', 'anchor'],
		...['image', 'video', 'icon', 'svg', 'rectangle', 'ellipse'],
		...['form', 'collection_list', 'search'],
	];
	export const isCore = (component: string) => names.includes(component);
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SiteImage } from '../server/assets/public-assets.ts';
	import type { SiteForm } from '../server/forms/public-forms.ts';
	import type { SiteLink } from '../server/content/public-relations.ts';
	import { QUERY_PARAM } from '../list-pages.ts';
	import { svgPicture } from '../svg.ts';
	import type { SiteNode } from './composition.ts';
	import Form from './Form.svelte';

	/** The built-in elements. Their fields are in `components.ts`. */
	interface Props {
		component: string;
		props: Record<string, unknown>;
		children: Snippet;
		slot: Snippet<[string]>;
		slots: string[];
		styles: Record<string, string>;
		cards?: SiteNode['cards'];
		/** Elements of one card, by its place. */
		card?: Snippet<[number]>;
		pages?: SiteNode['pages'];
		message?: string | undefined;
		excerpts?: SiteNode['excerpts'];
	}
	let {
		component,
		props,
		children,
		slot,
		slots,
		styles,
		cards = [],
		card,
		pages,
		message,
		excerpts = {},
	}: Props = $props();

	const text = $derived((name: string) => props[name] as string | undefined);
	/** In a variable, so that a style of the element is stronger. */
	const px = $derived((name: string) => `--snaga-${name}: ${Number(props[name] ?? 0)}px`);
	/** Without an address when its page is not on the site. */
	const link = $derived.by(() => {
		const { label: _, ...attributes } = (props.link ?? {}) as Partial<SiteLink>;
		return attributes;
	});
	const drawing = $derived(svgPicture(text('svg') ?? ''));
	const name = $derived(['snaga-' + component.replaceAll('_', '-'), styles.root]);
</script>

{#snippet words(name: string)}
	{#if excerpts[name]}
		{#each excerpts[name] as { text, isMatch }, index (index)}{#if isMatch}<mark>
					{text}
				</mark>{:else}{text}{/if}{/each}
	{:else}{text(name)}{/if}
{/snippet}

{#if component === 'section'}
	<section class={name}>{@render children()}</section>
{:else if ['container', 'div', 'row', 'column', 'grid'].includes(component)}
	<div class={name}>{@render children()}</div>
{:else if component === 'collection_list' && slots.includes('empty')}
	<!-- No list: a screen reader would announce one without items. -->
	<div class={name}><div class="snaga-empty">{@render slot('empty')}</div></div>
{:else if component === 'collection_list' && message !== undefined}
	<div class={name}><p class="snaga-empty">{message}</p></div>
{:else if component === 'collection_list'}
	<!-- Without anything in the card it is empty, as other containers: the editor makes room in it. -->
	<div class={name} role="list">
		{#if cards.some(({ nodes }) => nodes.length > 0)}{#each cards as { key }, index (key)}<div
					class={styles.item}
					role="listitem"
				>
					{@render card?.(index)}
				</div>{/each}{/if}
	</div>
	{#if pages}
		<nav class={['snaga-pages', styles.list_pages]} aria-label={pages.name}>
			{#if pages.previous}
				<a href={pages.previous.href} rel="prev" class={styles.list_page}>{pages.previous.label}</a>
			{/if}
			{#each pages.numbers as one, index (index)}
				{#if one}
					<a
						href={one.href}
						class={[styles.list_page, one.isCurrent && styles.list_page_current]}
						aria-label={`${pages.name} ${one.number}`}
						aria-current={one.isCurrent ? 'page' : undefined}
					>
						{one.number}
					</a>
				{:else}<span aria-hidden="true">…</span>{/if}
			{/each}
			{#if pages.next}
				<a href={pages.next.href} rel="next" class={styles.list_page}>{pages.next.label}</a>
			{/if}
		</nav>
	{/if}
{:else if component === 'heading'}
	<svelte:element this={`h${text('level') ?? 2}`} class={name}>
		{@render words('text')}
	</svelte:element>
{:else if component === 'paragraph'}
	<p class={name}>{@render words('text')}</p>
{:else if component === 'text'}
	<span class={name}>{@render words('text')}</span>
{:else if component === 'rich_text'}
	<!-- Made on the server from known marks only. -->
	<div class={name}>{@html text('content') ?? ''}</div>
{:else if component === 'list'}
	<svelte:element this={props.ordered ? 'ol' : 'ul'} class={name}>
		{#each (props.items ?? []) as { text?: string }[] as item, index (index)}
			<li>{item.text}</li>
		{/each}
	</svelte:element>
{:else if component === 'blockquote'}
	<blockquote class={name}>
		<p>{text('text')}</p>
		{#if props.source}<footer>{props.source}</footer>{/if}
	</blockquote>
{:else if component === 'button'}
	<a {...link} class={name} data-variant={props.variant ?? 'primary'}>
		{#if slots.includes('leading_icon')}{@render slot('leading_icon')}{/if}
		<span class={styles.label}>{text('label')}</span>
		{#if slots.includes('trailing_icon')}{@render slot('trailing_icon')}{/if}
		{#if slots.includes('badge')}{@render slot('badge')}{/if}
	</a>
{:else if component === 'link'}
	<a {...link} class={name}>{text('label')}</a>
{:else if component === 'link_block'}
	<a {...link} class={name}>{@render children()}</a>
{:else if component === 'divider'}
	<hr class={name} />
{:else if component === 'spacer'}
	<div class={name} style={px('height')} aria-hidden="true"></div>
{:else if component === 'anchor'}
	<div class={name} id={text('id') || undefined}></div>
{:else if component === 'image' && props.image}
	<img {...props.image as SiteImage} class={name} sizes="100vw" />
{:else if component === 'video'}
	<!-- svelte-ignore a11y_media_has_caption -->
	<video
		class={name}
		src={text('url')}
		poster={(props.poster as SiteImage | undefined)?.src}
		controls
		preload="metadata"
	></video>
{:else if component === 'icon'}
	<span
		class={name}
		style={`mask-image: url("${drawing}")`}
		role={props.alt ? 'img' : undefined}
		aria-label={text('alt')}
		aria-hidden={props.alt ? undefined : 'true'}
	></span>
{:else if component === 'svg'}
	<img class={name} src={drawing} alt={text('alt') ?? ''} />
{:else if component === 'form' && props.form}
	<Form
		value={props.form as SiteForm}
		success={text('message')}
		next={props.success === 'page' ? (props.page as SiteLink | undefined)?.href : undefined}
		submit={text('submit')}
		{styles}
	/>
{:else if component === 'search' && props.page}
	{const label = $derived(text('label') || 'Search')}
	{const [action, params] = $derived((props.page as SiteLink).href.split('?'))}
	<form class={name} role="search" {action}>
		<!-- A form without a script drops what its address has after the question mark. -->
		{#each new URLSearchParams(params) as [name, value], index (index)}
			<input type="hidden" {name} {value} />
		{/each}
		<label>
			<span class={styles.label}>{label}</span>
			<input
				type="search"
				name={QUERY_PARAM}
				value={text('query')}
				aria-label={label}
				class={styles.input}
			/>
		</label>
		<button class={styles.button}>{text('button') || 'Search'}</button>
	</form>
{:else if component === 'rectangle' || component === 'ellipse'}
	<div
		class={name}
		style={`${px('width')}; ${px('height')}; --snaga-color: ${text('color') ?? 'currentColor'}`}
		aria-hidden="true"
	></div>
{/if}

<style>
	/* `:where` weighs nothing, so any rule of the site is stronger. */
	:global {
		:where(.snaga-section) {
			padding-block: 4rem;
		}
		:where(.snaga-container) {
			max-width: 72rem;
			margin-inline: auto;
		}
		:where(.snaga-row) {
			display: flex;
			gap: 1rem;
		}
		:where(.snaga-column) {
			display: flex;
			flex-direction: column;
			gap: 1rem;
		}
		:where(.snaga-collection-list) {
			display: grid;
			gap: 1rem;
		}
		/* The whole width, whatever columns the cards have. */
		:where(.snaga-empty) {
			grid-column: 1 / -1;
			flex: 1 0 100%;
		}
		:where(p.snaga-empty) {
			margin: 0;
		}
		:where(.snaga-search) {
			display: flex;
			flex-wrap: wrap;
			align-items: flex-end;
			gap: 0.5rem;
		}
		:where(.snaga-search label) {
			display: flex;
			flex: 1 1 12rem;
			flex-direction: column;
			gap: 0.25rem;
		}
		:where(.snaga-search input, .snaga-search button) {
			box-sizing: border-box;
			padding: 0.5rem;
			border: 1px solid;
			background: transparent;
			color: inherit;
			font: inherit;
		}
		:where(.snaga-search input) {
			width: 100%;
		}
		:where(.snaga-search button) {
			padding-inline: 1rem;
			cursor: pointer;
		}
		:where(.snaga-pages) {
			display: flex;
			flex-wrap: wrap;
			gap: 0.25rem 1rem;
			margin-block-start: 1rem;
		}
		:where(.snaga-pages a) {
			color: inherit;
		}
		:where(.snaga-pages [aria-current]) {
			font-weight: bold;
			text-decoration: none;
		}
		:where(.snaga-grid) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 1rem;
		}
		/* It takes no room: no cell, no share of a row, and in a column not even a gap. */
		:where(.snaga-row, .snaga-grid) > :where(.snaga-anchor) {
			position: absolute;
		}
		:where(.snaga-section, .snaga-container, .snaga-div, .snaga-link-block) {
			--snaga-row-gap: 0px;
		}
		:where(.snaga-column) {
			--snaga-row-gap: 1rem;
		}
		:where(.snaga-section, .snaga-container, .snaga-div, .snaga-link-block, .snaga-column)
			> :where(.snaga-anchor) {
			margin-block-end: calc(-1 * var(--snaga-row-gap));
		}
		:where(.snaga-paragraph, .snaga-blockquote p) {
			white-space: pre-line;
		}
		:where(.snaga-button) {
			display: inline-flex;
			align-items: center;
			gap: 0.5rem;
			padding: 0.5rem 1rem;
			border: 1px solid;
			color: inherit;
			text-decoration: none;
		}
		:where(.snaga-link-block) {
			display: block;
			color: inherit;
			text-decoration: none;
		}
		:where(.snaga-image, .snaga-video) {
			display: block;
			max-width: 100%;
			height: auto;
		}
		:where(.snaga-icon) {
			display: inline-block;
			width: 1em;
			height: 1em;
			background: currentColor;
			mask: center / contain no-repeat;
		}
		:where(.snaga-svg, .snaga-rectangle, .snaga-ellipse) {
			max-width: 100%;
		}
		:where(.snaga-spacer, .snaga-rectangle, .snaga-ellipse) {
			height: var(--snaga-height);
		}
		:where(.snaga-rectangle, .snaga-ellipse) {
			width: var(--snaga-width);
			background: var(--snaga-color);
		}
		:where(.snaga-ellipse) {
			border-radius: 50%;
		}
	}
</style>
