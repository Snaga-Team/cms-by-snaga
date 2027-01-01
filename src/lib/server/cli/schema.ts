import { z } from 'zod';
import { roleSchema } from '../access/access.ts';
import { assetSchema, containerSchema } from '../assets/asset-schemas.ts';
import {
	blueprintSchema,
	fieldSchemas,
	fieldsetSchema,
	menuSchema,
} from '../blueprints/blueprint-schema.ts';
import { treeSchema } from '../content/tree.ts';
import { formSchema } from '../forms/forms.ts';
import { setSchema } from '../globals/globals.ts';
import { redirectsSchema } from '../seo/redirect-schemas.ts';
import { settingsSchema as seoSchema } from '../seo/seo-settings.ts';
import { settingsSchema } from '../settings/project-settings.ts';
import { collectionSchema } from '../storage/collections.ts';
import { taxonomySchema, termSchema } from '../taxonomies/taxonomies.ts';
import { CliError } from './cli-types.ts';

/** Kinds of files with the schemas that the CMS itself reads them with. */
const files: Record<string, { file: string; schema: z.ZodType }> = {
	collection: { file: 'collections/<handle>.yaml', schema: collectionSchema },
	blueprint: {
		file: 'blueprints/collections/<collection>/<blueprint>.yaml, blueprints/taxonomies|globals/<handle>.yaml',
		schema: blueprintSchema,
	},
	'menu-blueprint': { file: 'blueprints/navigation/<menu>.yaml', schema: menuSchema },
	fieldset: { file: 'fieldsets/<handle>.yaml', schema: fieldsetSchema },
	tree: { file: 'content/pages/tree.yaml', schema: treeSchema },
	taxonomy: { file: 'taxonomies/<handle>/taxonomy.yaml', schema: taxonomySchema },
	term: { file: 'taxonomies/<handle>/terms/<key>.yaml', schema: termSchema },
	set: {
		file: 'globals/<handle>/set.yaml, navigation/<handle>/menu.yaml, templates/<handle>/template.yaml, sections/<handle>/section.yaml',
		schema: setSchema,
	},
	form: { file: 'forms/<handle>/form.yaml', schema: formSchema },
	container: { file: 'assets/<handle>.yaml', schema: containerSchema },
	asset: { file: 'assets/<container>/<file>.yaml', schema: assetSchema },
	role: { file: 'roles/<handle>.yaml', schema: roleSchema },
	settings: { file: 'settings/project.yaml', schema: settingsSchema },
	seo: { file: 'seo/settings.yaml', schema: seoSchema },
	redirects: { file: 'seo/redirects.yaml', schema: redirectsSchema },
};

const toJson = (schema: z.ZodType) =>
	// A check in code has no JSON Schema: `validate` makes those.
	z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });

/** Without a name: what can be asked for. */
export function describeSchema(name: string | undefined) {
	if (!name) {
		return {
			files: Object.entries(files).map(([kind, { file }]) => ({ kind, file })),
			fields: Object.keys(fieldSchemas),
		};
	}
	const kind = Object.hasOwn(files, name) ? files[name] : undefined;
	if (kind) return { kind: name, file: kind.file, schema: toJson(kind.schema) };
	const type = name.replace(/^field:/, '');
	if (Object.hasOwn(fieldSchemas, type)) {
		const schema = fieldSchemas[type as keyof typeof fieldSchemas];
		return { kind: `field:${type}`, file: 'an item of `fields`', schema: toJson(schema) };
	}
	throw new CliError(
		`There is no schema “${name}”. There are: ${Object.keys(files).join(', ')}, and the types of fields: ${Object.keys(fieldSchemas).join(', ')}`,
	);
}
