#!/usr/bin/env node
// `pnpm cms validate`: what the CMS knows about this site. Only `page` and `import` change files.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.cwd();
const args = process.argv.slice(2).filter((arg) => arg !== '--');
const isJson = args.includes('--json');
const names = args.filter((arg) => arg !== '--json');
const config = join(root, 'snaga.config.ts');

/**
 * The CMS and the config are TypeScript, and Node does not read TypeScript in `node_modules`. Vite
 * of the site does, without starting a server.
 */
async function ask() {
	if (!existsSync(config))
		throw new Error('Run it in the folder of a site, next to snaga.config.ts');
	if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
	const require = createRequire(config);
	const { runnerImport } = await import(pathToFileURL(require.resolve('vite')).href);
	const id = 'virtual:snaga-cli';
	const cli = fileURLToPath(new URL('../src/lib/server/cli/index.ts', import.meta.url));
	const code = `import { answer } from ${JSON.stringify(cli)};
export default await answer(${JSON.stringify(names)}, ${JSON.stringify(root)}, () => import(${JSON.stringify(config)}));`;
	const { module } = await runnerImport(id, {
		root,
		logLevel: 'error',
		resolve: { noExternal: ['@snaga/cms'] },
		plugins: [
			{
				name: 'snaga-cli',
				resolveId: (source) => (source === id ? id : undefined),
				load: (source) => (source === id ? code : undefined),
			},
		],
	});
	return module.default;
}

// The CMS logs a broken file each time it reads it. The answer names it once.
const log = console.error;
console.error = (...all) => {
	if (!String(all[0]?.message).startsWith('Invalid file ')) log(...all);
};
try {
	const { data, text, failed } = await ask();
	console.log(isJson ? JSON.stringify(data, null, 2) : text);
	if (failed) process.exitCode = 1;
} catch (error) {
	if (isJson) console.log(JSON.stringify({ error: error.message }));
	else log(`✗ ${error.message}`);
	process.exitCode = 1;
}
