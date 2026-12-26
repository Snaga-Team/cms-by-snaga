<script lang="ts">
	import type { EntryAddress } from '../../api-routes.ts';
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Globe from '@lucide/svelte/icons/globe';
	import Minus from '@lucide/svelte/icons/minus';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import X from '@lucide/svelte/icons/x';
	import { onMount } from 'svelte';
	import type { LocaleStatus, PageChecks } from '../../server/content/content-types.ts';
	import type { PreviewAddress } from '../../server/visual/preview.ts';
	import { breakpoints } from '../../styles.ts';
	import { api } from '../api.ts';
	import { localeName, type DraftForm } from '../content/draft-form.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';

	/** What is wrong with the page now, without publishing it. */
	interface Props {
		form: DraftForm;
		path: EntryAddress;
		locales: LocaleStatus[];
		/** Sends the latest edits, so the server checks what is on the screen. */
		onsync: () => Promise<boolean>;
		/** Undefined: the entry has no page on the site. */
		hasPage: boolean;
		onissue: (path: string) => void;
		onclose: () => void;
	}
	let { form, path, locales, onsync, hasPage, onissue, onclose }: Props = $props();

	interface Line {
		message: string;
		kind: 'error' | 'warning';
		path?: string;
		href?: string;
	}
	/** A string says why the check was not possible. */
	type Result = Line[] | string;

	let found = $state.raw<PageChecks>();
	let width = $state.raw<Result>([]);
	let busy = $state(false);
	let failure = $state('');
	let heading: HTMLElement;

	const linesOf = (check: string): Line[] =>
		found?.issues.filter((issue) => issue.check === check) ?? [];
	const translation = $derived<Line[]>(
		form.isTranslation
			? form.todo.map(({ handle, label, state }) => ({
					message: `${label}: ${state.toLowerCase()}`,
					kind: 'warning',
					path: handle,
				}))
			: locales
					.filter(({ locale }) => locale !== form.locale)
					.flatMap(({ locale, status, outdated, missing = 0 }) => {
						const state = !status
							? 'not created'
							: [outdated && 'outdated', missing > 0 && `${missing} missing`]
									.filter(Boolean)
									.join(', ');
						return state
							? [
									{
										message: `${localeName(locale)}: ${state}`,
										kind: 'warning' as const,
										href: `?${new URLSearchParams({ locale })}`,
									},
								]
							: [];
					}),
	);
	const groups = $derived<{ label: string; result: Result; icon?: typeof Globe }[]>([
		{ label: 'Structure', result: linesOf('structure') },
		{ label: 'Component bindings', result: linesOf('bindings') },
		{ label: 'Required fields', result: linesOf('fields') },
		{ label: 'Accessibility', result: linesOf('accessibility') },
		{ label: 'SEO', result: hasPage ? linesOf('seo') : 'Not available without a page' },
		{ label: 'Localization', result: translation, icon: Globe },
		{ label: 'Responsive layout', result: width },
	]);
	const amountOf = (lines: Line[]) => {
		const errors = lines.filter(({ kind }) => kind === 'error').length;
		const warnings = lines.length - errors;
		return [errors && count(errors, 'error'), warnings && count(warnings, 'warning')]
			.filter(Boolean)
			.join(', ');
	};

	/** A page that has not come by then is not going to. */
	const PATIENCE = 15_000;
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	/** Opens the page out of sight and looks for content wider than the window. */
	async function measure(): Promise<Result> {
		if (!hasPage) return 'Not available without a page';
		const query = new URLSearchParams({ locale: form.locale });
		const answer = await api('GET', `${path}/preview?${query}`);
		if (!answer.ok || !answer.data.href) return 'Not available without an address';
		const frame = document.createElement('iframe');
		frame.title = 'Check of the layout';
		frame.tabIndex = -1;
		frame.ariaHidden = 'true';
		frame.style.cssText =
			'position:fixed;left:-10000px;top:0;height:900px;visibility:hidden;border:0';
		frame.style.width = `${breakpoints[0].width}px`;
		frame.src = answer.data.href;
		try {
			const loaded = new Promise((done) => frame.addEventListener('load', () => done(true)));
			document.body.append(frame);
			if (!(await Promise.race([loaded, pause(PATIENCE)]))) return 'The page did not open';
			const lines: Line[] = [];
			for (const { label, width } of breakpoints) {
				frame.style.width = `${width}px`;
				// Scripts of the site may lay it out themselves.
				await pause(150);
				const page = frame.contentDocument;
				const view = frame.contentWindow;
				if (!page?.body || !view) return 'The page did not open';
				const isCut = [page.documentElement, page.body].some((element) =>
					['hidden', 'clip'].includes(view.getComputedStyle(element).overflowX),
				);
				const extra = page.documentElement.scrollWidth - page.documentElement.clientWidth;
				if (extra > 1 && !isCut) {
					const message = `${label}: the content is ${extra} px wider than ${width} px`;
					lines.push({ kind: 'warning', message });
				}
			}
			return lines;
		} catch {
			return 'The page did not open';
		} finally {
			frame.remove();
		}
	}
	async function run() {
		if (busy) return;
		busy = true;
		failure = '';
		if (await onsync()) {
			const query = new URLSearchParams({ locale: form.locale });
			const [result, layout] = await Promise.all([
				api('GET', `${path}/checks?${query}`),
				measure(),
			]);
			if (result.ok) {
				found = result.data;
				width = layout;
				form.errors = found.issues
					.filter(({ kind }) => kind === 'error')
					.map(({ path: handle, message }) => ({ handle, message }));
			} else failure = result.message;
		} else failure = 'The latest edits did not reach the server.';
		busy = false;
	}
	onMount(() => {
		heading.focus();
		void run();
	});
</script>

<section class="flex min-h-0 flex-col bg-card text-card-foreground" aria-labelledby="page-checks">
	<div class="flex min-h-13 shrink-0 items-center justify-between gap-2 border-b px-4">
		<h2 id="page-checks" tabindex="-1" class="text-base font-bold outline-none" bind:this={heading}>
			Page checks
		</h2>
		<Button variant="ghost" size="icon" aria-label="Close page checks" onclick={onclose}>
			<X aria-hidden="true" />
		</Button>
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto p-4">
		<p class="sr-only" role="status">
			{busy ? 'Checking the page' : found ? 'The page is checked' : ''}
		</p>
		{#if failure}<div class="mb-4"><Alert title="Not checked">{failure}</Alert></div>{/if}
		{#if found}
			<ul class={['flex flex-col gap-4', busy && 'opacity-50']}>
				{#each groups as { label, result, icon } (label)}
					{const lines = $derived(typeof result === 'string' ? [] : result)}
					{const isError = $derived(lines.some(({ kind }) => kind === 'error'))}
					{const Icon = $derived(
						typeof result === 'string'
							? Minus
							: isError
								? CircleAlert
								: lines.length > 0
									? (icon ?? TriangleAlert)
									: CircleCheck,
					)}
					<li>
						<div class="flex items-start gap-2">
							<Icon
								class={[
									'mt-0.5 size-4 shrink-0',
									isError
										? 'text-danger-text'
										: lines.length > 0
											? 'text-warning-text'
											: 'text-muted-foreground',
								]}
								aria-hidden="true"
							/>
							<p class="min-w-0">
								<span class="font-medium">{label}</span>
								<span class="text-muted-foreground">
									· {typeof result === 'string' ? result : amountOf(result) || 'No problems'}
								</span>
							</p>
						</div>
						{#if lines.length > 0}
							<ul class="mt-1 ml-6">
								{#each lines as { message, path, href }, index (index)}
									<li>
										{#if path !== undefined}
											<button
												type="button"
												class="min-h-8 w-full cursor-pointer py-1 text-left wrap-anywhere text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
												onclick={() => onissue(path)}
											>
												{message}
											</button>
										{:else if href}
											<a
												{href}
												class="block min-h-8 py-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
											>
												{message}
											</a>
										{:else}
											<p class="py-1 text-muted-foreground">{message}</p>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		<Button variant="outline" class="mt-6" disabled={busy} onclick={run}>
			{busy ? 'Checking…' : 'Run checks'}
		</Button>
	</div>
</section>
