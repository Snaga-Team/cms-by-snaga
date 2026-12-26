import { execFile } from 'node:child_process';
import { access, constants, glob, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import manifest from '../../../../package.json' with { type: 'json' };
import type { SnagaConfig } from '../../index.ts';
import { readMailer } from '../access/mail.ts';
import { readSso } from '../access/sso.ts';
import { isMissing } from '../storage/files.ts';

export interface Finding {
	status: 'ok' | 'warning' | 'error';
	about: string;
	message: string;
}

const run = promisify(execFile);
const readText = (path: string) =>
	readFile(path, 'utf8').catch((error: unknown) => {
		if (isMissing(error)) return undefined;
		throw error;
	});
const major = (version: string) => Number(/\d+/.exec(version)?.[0]);

/** Looks at everything around the content: versions, the files that connect the CMS, settings. */
export async function examine(root: string, config: SnagaConfig | undefined): Promise<Finding[]> {
	const findings: Finding[] = [];
	const add = (status: Finding['status'], about: string, message: string) =>
		findings.push({ status, about, message });

	const node = process.versions.node;
	if (major(node) >= major(manifest.engines.node)) add('ok', 'node', node);
	else add('error', 'node', `The CMS needs Node ${manifest.engines.node}, this is ${node}`);

	const require = createRequire(join(root, 'package.json'));
	for (const [name, wanted] of Object.entries(manifest.peerDependencies)) {
		const path = require.resolve.paths(name)?.map((folder) => join(folder, name, 'package.json'));
		const texts = await Promise.all((path ?? []).map(readText));
		const text = texts.find((one) => one !== undefined);
		if (!text) {
			add('error', name, 'It is not installed. Run pnpm install');
			continue;
		}
		const { version } = JSON.parse(text) as { version: string };
		// With 0.x the second number is the one that breaks things.
		const line = (one: string) =>
			/\d+/.exec(one)![0] === '0' ? /0\.\d+/.exec(one)![0] : major(one);
		if (line(version) === line(wanted)) add('ok', name, version);
		else add('error', name, `The CMS needs ${wanted}, this is ${version}`);
	}

	const sources = new Map<string, string>();
	for await (const path of glob('src/**/*.{svelte,ts,js}', { cwd: root })) {
		sources.set(path, (await readText(join(root, path))) ?? '');
	}
	const code = [...sources.values()].join('\n');
	const hooks = sources.get('src/hooks.server.ts') ?? sources.get('src/hooks.server.js');
	if (!hooks)
		add('error', 'src/hooks.server.ts', 'It is missing. It must export init and handle of the CMS');
	else if (!/\binit\b/.test(hooks) || !/\bhandle\b/.test(hooks)) {
		add('error', 'src/hooks.server.ts', 'It must export both init and handle of the CMS');
	} else add('ok', 'src/hooks.server.ts', 'It exports init and handle');
	for (const [from, what] of [
		['@snaga/cms/server', 'Nothing calls createCms, so the site has no CMS'],
		['@snaga/cms/admin', 'No route shows <Admin>, so /admin does not open'],
		['@snaga/cms/preview', 'No layout has <Preview />, so the visual editor cannot show a page'],
	] as const) {
		if (code.includes(from)) add('ok', from, 'The site uses it');
		else add('error', from, what);
	}
	// `const components = { hero: Hero }`. When it is put together in another way, any mention will do.
	const maps = [...code.matchAll(/\bcomponents\b[^={;]*=\s*\{+([^}]*)\}/g)].map(([, map]) => map!);
	const passed = maps.length > 0 && !maps.some((map) => map.includes('...')) ? maps.join() : code;
	for (const name of Object.keys(config?.components ?? {})) {
		if (new RegExp(`\\b${name}\\b`).test(passed)) continue;
		add(
			'warning',
			`component ${name}`,
			'It is in snaga.config.ts, but the site does not seem to show it. Pass it to <Composition components={…}>',
		);
	}

	const env = process.env;
	const secret = env.SNAGA_SECRET;
	if (!secret) {
		add(
			'warning',
			'SNAGA_SECRET',
			'It is not set. Development works without it, production does not start',
		);
	} else if (secret.length < 32) add('error', 'SNAGA_SECRET', 'It needs at least 32 characters');
	else add('ok', 'SNAGA_SECRET', 'It is set');
	if (!env.ORIGIN) add('warning', 'ORIGIN', 'It is not set. Emails and production need it');
	else if (!URL.canParse(env.ORIGIN))
		add('error', 'ORIGIN', 'It must be an address such as https://example.com');
	else add('ok', 'ORIGIN', env.ORIGIN);
	// The message names the variable and never has its value.
	for (const [about, read] of [
		['email', () => readMailer(env, env.ORIGIN)],
		['single sign-on', () => readSso(env, env.ORIGIN)],
	] as const) {
		try {
			add('ok', about, read() ? 'It is set up' : 'It is off');
		} catch (error) {
			add('error', about, (error as Error).message);
		}
	}
	const scripts = JSON.parse((await readText(join(root, 'package.json'))) ?? '{}') as {
		scripts?: Record<string, string>;
	};
	const hasEnv = (await readText(join(root, '.env'))) !== undefined;
	if (hasEnv && scripts.scripts?.dev?.trim().startsWith('vite')) {
		add(
			'warning',
			'package.json',
			'Vite does not pass .env to the CMS. Use "dev": "node --env-file-if-exists=.env node_modules/vite/bin/vite.js dev"',
		);
	}

	for (const path of ['data/', '.env']) {
		try {
			await run('git', ['check-ignore', '-q', path], { cwd: root });
			add('ok', path, 'Git ignores it');
		} catch (error) {
			// 1 is the answer “not ignored”, everything else means that there is no Git here.
			if ((error as { code?: unknown }).code !== 1) continue;
			add('error', path, 'It has private data and Git does not ignore it. Add it to .gitignore');
		}
	}
	try {
		await access(root, constants.W_OK);
	} catch {
		add('error', 'the folder of the site', 'The CMS cannot write here');
	}
	return findings;
}
