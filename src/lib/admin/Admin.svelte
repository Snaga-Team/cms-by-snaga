<script lang="ts">
	import './theme.css';
	import { untrack } from 'svelte';
	import { accentVariables } from '../accent.ts';
	import type { AdminData } from '../server/handle.ts';
	import DemoStrip from './DemoStrip.svelte';
	import { setDemo } from './demo.ts';
	import { setDates } from './dates.svelte.ts';
	import { setPreferences } from './utilities/preferences.svelte.ts';
	import Lazy from './ui/Lazy.svelte';
	import { initially } from './initially.ts';

	// The screens are loaded when needed: the sign-in does not bring the rest of the admin.
	const authScreen = () => import('./access/AuthScreen.svelte');
	const forgotPassword = () => import('./access/ForgotPassword.svelte');
	const resetPassword = () => import('./access/ResetPassword.svelte');
	const section = () => import('./Section.svelte');
	const sharedScreen = () => import('./visual/SharedScreen.svelte');
	const ssoScreen = () => import('./access/SsoScreen.svelte');
	const twoFactorSetup = () => import('./access/TwoFactorSetup.svelte');

	let data: AdminData = $props();

	// Before the first screen, then again after Settings are saved.
	setDemo(initially(() => data.demo !== undefined));
	setDates(initially(() => data.dates));
	$effect.pre(() => setDates(data.dates));
	// Once for a person: later the answer of the server can be older than what they have just chosen.
	const userId = $derived(data.user?.id);
	$effect.pre(() => {
		if (userId) untrack(() => setPreferences({ theme: data.theme, cursors: data.cursors }));
	});
	$effect.pre(() => {
		if (!data.accent) return;
		// Dialogs and menus are drawn outside of the screens, so the whole page takes it.
		const { style } = document.documentElement;
		const variables = Object.entries(accentVariables(data.accent));
		for (const [name, value] of variables) style.setProperty(name, value);
		return () => {
			for (const [name] of variables) style.removeProperty(name);
		};
	});
</script>

{#if data.demo}<DemoStrip href={data.demo.href} />{/if}
{#if data.path === 'invite'}
	<!-- Also for someone who is signed in: the link may be for another person. -->
	<Lazy
		load={authScreen}
		props={{ mode: 'invite', siteName: data.siteName, sso: data.sso, returnTo: '/admin' }}
		fullscreen
	/>
{:else if data.path === 'shared'}
	<Lazy load={sharedScreen} fullscreen />
{:else if data.path === 'forgot-password'}
	<Lazy load={forgotPassword} props={{ sendsEmail: data.sendsEmail }} fullscreen />
{:else if data.path === 'reset-password'}
	<Lazy load={resetPassword} fullscreen />
{:else if data.user && data.path === 'profile/two-factor'}
	<Lazy load={twoFactorSetup} fullscreen />
{:else if data.user}
	<Lazy load={section} props={{ data: { ...data, user: data.user } }} fullscreen />
{:else if data.sso && data.path === 'sso'}
	<Lazy load={ssoScreen} props={{ sso: data.sso, returnTo: data.returnTo }} fullscreen />
{:else}
	<Lazy
		load={authScreen}
		props={{
			mode: data.path === 'setup' ? 'setup' : 'login',
			siteName: data.siteName,
			sso: data.sso,
			returnTo: data.returnTo,
		}}
		fullscreen
	/>
{/if}
