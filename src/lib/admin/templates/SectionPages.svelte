<script lang="ts">
	import type { SectionHolder } from '../../server/templates/section-impact.ts';
	import type { SectionPage } from '../../server/templates/section-impact-types.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import { captionClass } from '../ui/Caption.svelte';

	/** Pages that show a shared section, on the site or in a draft. */
	interface Props {
		pages: SectionPage[];
		/** Those that have it, whether or not a page does. */
		templates?: SectionHolder[];
		/** Pages that the person cannot open. */
		hidden?: number;
	}
	let { pages, templates = [], hidden = 0 }: Props = $props();
	/** One language needs no name. */
	const isMultilingual = $derived(new Set(pages.map(({ locale }) => locale)).size > 1);
	const rows = $derived([
		...pages.map(({ title, address, locale, source, state }) => ({
			title,
			note: [address && decodeURI(address), isMultilingual && locale.toUpperCase()]
				.filter(Boolean)
				.join(' · '),
			source,
			state,
		})),
		...templates.map(({ title, variant, state }) => ({
			title,
			note: variant.title,
			source: 'Template',
			state,
		})),
	]);
</script>

{#if rows.length > 0}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="max-h-80 overflow-y-auto border" tabindex="0" role="region" aria-label="Pages">
		<table class="w-full text-left">
			<thead class={['bg-secondary', captionClass()]}>
				<tr>
					{#each ['Page', 'Source', 'State'] as name (name)}
						<th class="px-3 py-2 font-medium">{name}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as { title, note, source, state }, index (index)}
					<tr class="border-t">
						<td class="px-3 py-2">
							<p class="font-medium wrap-anywhere">{title}</p>
							{#if note}
								<p class="font-mono text-xs wrap-anywhere text-muted-foreground">{note}</p>
							{/if}
						</td>
						<td class="px-3 py-2 text-muted-foreground">{source}</td>
						<td class="px-3 py-2">
							<Badge>
								<span
									class={['size-1.5', state === 'live' ? 'bg-success' : 'bg-muted-foreground']}
									aria-hidden="true"
								></span>
								{state === 'live' ? 'Live' : 'Draft'}
							</Badge>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
{#if hidden > 0}
	<Alert variant="info">
		{count(hidden, 'more page')}
		{hidden === 1 ? 'has' : 'have'} it. Your role cannot open {hidden === 1 ? 'it' : 'them'}.
	</Alert>
{/if}
