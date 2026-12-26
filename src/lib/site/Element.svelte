<script lang="ts">
	import type { Component } from 'svelte';
	import { BODY, SHARED } from '../composition.ts';
	import { canvas } from '../preview/editing.svelte.ts';
	import type { SiteNode } from './composition.ts';
	import Core, { isCore } from './Core.svelte';
	import Element from './Element.svelte';

	interface Props {
		node: SiteNode;
		components: Record<string, Component<any>>;
	}
	let { node, components }: Props = $props();
	const { mark, styles = {} } = $derived(node);
	const path = $derived(
		node.section === undefined ? mark && `${mark}.${node.id}` : `sections.${node.section}`,
	);

	const Own = $derived(
		Object.hasOwn(components, node.component) ? components[node.component] : undefined,
	);
	const slots = $derived(Object.keys(node.slots).filter((name) => node.slots[name]!.length > 0));
</script>

{#snippet slot(name: string)}
	{#each node.slots[name] ?? [] as inside (inside.id)}
		<Element node={inside} {components} />
	{/each}
{/snippet}
{#snippet children()}{@render slot('children')}{/snippet}
{#snippet notice(text: string)}
	<p role="alert" class="snaga-notice">{text}</p>
{/snippet}

<!-- The editor finds the element between its marks. They are no part of the layout,
     and there is no space around them: it would be seen between words. -->
{#if path}{@html `<!--snaga:${path}-->`}{/if}<svelte:boundary>
	{#if node.component === BODY}
		{#if slots.length > 0}{@render children()}
		{:else if mark}{@render notice('Body. This entry has no content of its own yet.')}{/if}
	{:else if node.component === SHARED}
		{#if slots.length > 0}{@render children()}
		{:else if mark}{@render notice(`${node.label}. There is nothing published to show here.`)}{/if}
	{:else if mark && node.component === 'form' && !node.props?.form}
		{@render notice(`${node.label}. Choose a form to show here.`)}
	{:else if mark && node.component === 'image' && !Own && node.props && !node.props.image}
		<div
			class={['snaga-picture', styles.root]}
			role="img"
			aria-label="Image without a picture"
		></div>
	{:else if node.props && Own}
		<Own {...node.props} {children} {slot} {slots} {styles} editing={canvas.editing} />
	{:else if node.props && isCore(node.component)}
		<Core component={node.component} props={node.props} {children} {slot} {slots} {styles} />
	{:else if mark}
		{@render notice(`${node.label} is no longer registered. Its data is retained.`)}
	{/if}
	{#snippet failed()}
		{#if mark}
			{@render notice(`${node.label} could not render. The rest of the page is available.`)}
		{/if}
	{/snippet}
</svelte:boundary>{#if path}{@html `<!--/snaga:${path}-->`}{/if}

<style>
	/* Only in the editor. Colors of the browser, because the site has its own. */
	.snaga-notice {
		margin: 0;
		padding: 0.75rem;
		border: 1px solid;
		background: Canvas;
		color: CanvasText;
		font: 0.875rem/1.5 system-ui;
	}
	/* Weighs nothing, so a size of the element is stronger. */
	:where(.snaga-picture) {
		box-sizing: border-box;
		width: 100%;
		max-width: 20rem;
		aspect-ratio: 16 / 9;
		background: color-mix(in srgb, currentColor 12%, transparent);
	}
</style>
