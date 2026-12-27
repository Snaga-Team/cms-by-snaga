#!/usr/bin/env node
// `pnpm dlx github:Snaga-Team/cms-by-snaga my-site` makes a new site from the template.
import { createSite } from './create-site.mjs';

const [folder, ...rest] = process.argv.slice(2);
if (!folder || folder.startsWith('-') || rest.length > 0) {
	console.error('Name the folder of the new site: pnpm dlx github:Snaga-Team/cms-by-snaga my-site');
	process.exitCode = 1;
} else {
	try {
		const site = await createSite(folder);
		console.log(`The site is in ${site}

  cd ${folder}
  pnpm install
  pnpm dev

Then open http://localhost:5173/admin. The code for the first account appears in the terminal.`);
	} catch (error) {
		console.error(`✗ ${error.message}`);
		process.exitCode = 1;
	}
}
