import type { ContentNote, Stub } from './content.ts';

export interface Reason {
	message: string;
	fix: string;
}

export const noteReasons: Record<ContentNote, Reason> = {
	tables: {
		message: 'Tables become plain lines',
		fix: 'Formatted text has no tables. The cells stay as text with | between them.',
	},
	embeds: {
		message: 'Embedded parts are lost',
		fix: 'Add a link to them by hand.',
	},
	scripts: {
		message: 'Scripts and styles are removed',
		fix: 'Code from a text never gets on the site.',
	},
	links: {
		message: 'Some links become plain text',
		fix: 'Their addresses are not safe or not complete.',
	},
	rules: {
		message: 'Divider lines are removed',
		fix: 'Formatted text has no divider lines.',
	},
	deep: {
		message: 'A part of the text is lost: its elements are nested too deeply',
		fix: 'Simplify the text in WordPress.',
	},
	layout: {
		message: 'Columns and groups become one text',
		fix: 'Their content stays, one after another.',
	},
	builder: {
		message: 'Made with a page builder',
		fix: 'Only texts and pictures move. Check the order of the parts.',
	},
	media: {
		message: 'Videos and other players become links',
		fix: 'Formatted text has no players.',
	},
	videos: {
		message: 'Videos still play from the old site',
		fix: 'Upload them to where they can stay, and change the address in the element Video.',
	},
	foreign: {
		message: 'Pictures from other sites do not move',
		fix: 'Only files of the old site and of its library are taken. Upload others to Assets by hand.',
	},
	images: {
		message: 'Some pictures do not move',
		fix: 'They stand in headings or tables, or have no proper address.',
	},
	gone: {
		message: 'A gallery has pictures that are not in the export',
		fix: 'Export All content, or add the pictures by hand.',
	},
};

/** The fix of every stub: it stays in the text, and the entry waits until it is removed. */
export const STUB_FIX =
	'The entry is not published while the placeholder is there. Remove it in the import report, or replace it by hand.';

export const stubReason = ({ kind, name }: Stub): Reason => ({
	message: `${kind === 'block' ? `Block ${name.replace(/^core\//, '')}` : `Shortcode [${name}]`} stays as a placeholder`,
	fix: STUB_FIX,
});

const PLUGIN_FORM = 'Forms are made anew in Tools → Forms';
const THEME = 'The look of the site does not move';
const ORDERS = 'Orders and customers do not move';
const INTERNAL = 'WordPress needs it only for itself';

/** Things that WordPress and plugins keep as posts, and that are not content. */
export const notContent: Record<string, { title: string; reason: string }> = {
	revision: { title: 'Older versions', reason: 'Only the current version moves' },
	custom_css: { title: 'Styles of the theme', reason: THEME },
	customize_changeset: { title: 'Changes of the theme', reason: THEME },
	wp_template: { title: 'Templates', reason: THEME },
	wp_template_part: { title: 'Parts of templates', reason: THEME },
	wp_global_styles: { title: 'Global styles', reason: THEME },
	wp_font_family: { title: 'Fonts', reason: THEME },
	wp_font_face: { title: 'Font files', reason: THEME },
	wp_navigation: { title: 'Menus of a block theme', reason: 'They are a part of the theme' },
	elementor_library: { title: 'Elementor templates', reason: THEME },
	et_pb_layout: { title: 'Divi layouts', reason: THEME },
	oembed_cache: { title: 'Saved embeds', reason: INTERNAL },
	sidebar: { title: 'Sidebars', reason: THEME },
	user_request: { title: 'Requests about personal data', reason: INTERNAL },
	'acf-field-group': { title: 'ACF field groups', reason: 'Settings of plugins do not move' },
	'acf-field': { title: 'ACF fields', reason: 'Settings of plugins do not move' },
	wpcf7_contact_form: { title: 'Contact Form 7 forms', reason: PLUGIN_FORM },
	wpforms: { title: 'WPForms forms', reason: PLUGIN_FORM },
	'mc4wp-form': { title: 'Mailchimp forms', reason: PLUGIN_FORM },
	flamingo_inbound: { title: 'Submissions of forms', reason: 'Submissions have personal data' },
	flamingo_contact: { title: 'Contacts of forms', reason: 'Contacts have personal data' },
	shop_order: { title: 'Shop orders', reason: ORDERS },
	shop_order_refund: { title: 'Refunds', reason: ORDERS },
	shop_subscription: { title: 'Subscriptions', reason: ORDERS },
	shop_coupon: { title: 'Coupons', reason: 'SnagaCMS has no shop' },
	product_variation: { title: 'Variations of products', reason: 'SnagaCMS has no shop' },
};
