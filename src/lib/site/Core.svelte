<script lang="ts" module>
	const names = [
		...['section', 'container', 'div', 'row', 'column', 'grid'],
		...['heading', 'paragraph', 'text', 'rich_text', 'list', 'blockquote'],
		...['button', 'link', 'link_block', 'divider', 'spacer'],
		...['image', 'video', 'icon', 'svg', 'rectangle', 'ellipse'],
		'form',
	];
	export const isCore = (component: string) => names.includes(component);
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SiteImage } from '../server/assets/public-assets.ts';
	import type { SiteForm } from '../server/forms/public-forms.ts';
	import type { SiteLink } from '../server/content/public-relations.ts';
	import Form from './Form.svelte';

	/** The built-in elements. Their fields are in `components.ts`. */
	interface Props {
		component: string;
		props: Record<string, unknown>;
		children: Snippet;
		slot: Snippet<[string]>;
		slots: string[];
		styles: Record<string, string>;
	}
	let { component, props, children, slot, slots, styles }: Props = $props();

	const text = $derived((name: string) => props[name] as string | undefined);
	/** In a variable, so that a style of the element is stronger. */
	const px = $derived((name: string) => `--snaga-${name}: ${Number(props[name] ?? 0)}px`);
	/** Without an address when its page is not on the site. */
	const link = $derived.by(() => {
		const { label: _, ...attributes } = (props.link ?? {}) as Partial<SiteLink>;
		return attributes;
	});
	/** Not needed on a page, but a picture is nothing without it. */
	const withNamespace = (svg: string) =>
		/<svg[^>]*\sxmlns=/.test(svg)
			? svg
			: svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
	/** Code of SVG can have scripts. In a picture a browser does not run them. */
	const drawing = $derived(
		`data:image/svg+xml,${encodeURIComponent(withNamespace(text('svg') ?? ''))}`,
	);
	const name = $derived(['snaga-' + component.replaceAll('_', '-'), styles.root]);
</script>

{#if component === 'section'}
	<section class={name}>{@render children()}</section>
{:else if ['container', 'div', 'row', 'column', 'grid'].includes(component)}
	<div class={name}>{@render children()}</div>
{:else if component === 'heading'}
	<svelte:element this={`h${text('level') ?? 2}`} class={name}>{text('text')}</svelte:element>
{:else if component === 'paragraph'}
	<p class={name}>{text('text')}</p>
{:else if component === 'text'}
	<span class={name}>{text('text')}</span>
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
		:where(.snaga-grid) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 1rem;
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
