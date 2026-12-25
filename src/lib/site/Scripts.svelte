<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import { PREVIEW } from '../preview/messages.ts';
	import type { SiteScripts } from '../scripts.ts';
	import { CONSENT_EVENT } from './consent.ts';
	import { ScriptLoader } from './script-loader.ts';

	/**
	 * Integrations and custom scripts of Settings. Stands once, in the outer layout of the site. What
	 * needs consent waits for `setConsent`.
	 */
	let { value }: { value: SiteScripts } = $props();
	const isAdmin = (pathname: string) => /^\/admin(\/|$)/.test(decodeURI(pathname));

	const loader = new ScriptLoader();
	/** For as long as the document lives: links in a preview lead to ordinary pages. */
	let isOff = false;

	/** Inside an editor, whatever page it shows. */
	function isInAdmin(): boolean {
		try {
			return parent !== window && isAdmin(parent.location.pathname);
		} catch {
			// The page around is of another site.
			return false;
		}
	}
	onMount(() => {
		isOff = new URLSearchParams(location.search).has(PREVIEW) || isInAdmin();
		if (isOff) return;
		window.addEventListener(CONSENT_EVENT, loader.update);
		return () => window.removeEventListener(CONSENT_EVENT, loader.update);
	});
	$effect(() => {
		const items = value;
		if (!isOff) loader.show(items);
	});
	// Scripts live until the next page load, and the admin must not start among them.
	beforeNavigate(({ to, willUnload, cancel }) => {
		if (!to || willUnload || !loader.hasRun || !isAdmin(to.url.pathname)) return;
		cancel();
		location.assign(to.url);
	});
</script>
