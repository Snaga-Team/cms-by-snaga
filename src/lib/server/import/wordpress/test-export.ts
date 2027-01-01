/** For tests: an export of a site that does not exist. */
export interface TestItem {
	id: number;
	type?: string;
	title?: string;
	status?: string;
	password?: string;
	content?: string;
	excerpt?: string;
	slug?: string;
	link?: string;
	date?: string;
	parent?: number;
	/** Its place in a menu. */
	order?: number;
	file?: string;
	meta?: Record<string, string>;
	terms?: [taxonomy: string, slug: string, name: string][];
	comments?: number;
}

const cdata = (text: string) => `<![CDATA[${text.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;

function itemOf(item: TestItem): string {
	const { id, type = 'post', title = `Post ${id}`, status = 'publish', content = '' } = item;
	const terms = (item.terms ?? []).map(
		([taxonomy, slug, name]) =>
			`<category domain="${taxonomy}" nicename="${slug}">${cdata(name)}</category>`,
	);
	const meta = Object.entries(item.meta ?? {}).map(
		([key, value]) =>
			`<wp:postmeta><wp:meta_key>${cdata(key)}</wp:meta_key><wp:meta_value>${cdata(value)}</wp:meta_value></wp:postmeta>`,
	);
	const comment =
		'<wp:comment><wp:comment_author_email>secret@old.test</wp:comment_author_email><wp:comment_content>Hi</wp:comment_content></wp:comment>';
	return `<item>
	<title>${cdata(title)}</title>
	<link>${item.link ?? `https://old.example/${id}/`}</link>
	<dc:creator>${cdata('anna')}</dc:creator>
	<content:encoded>${cdata(content)}</content:encoded>
	<excerpt:encoded>${cdata(item.excerpt ?? '')}</excerpt:encoded>
	<wp:post_id>${id}</wp:post_id>
	<wp:post_date>${cdata('2020-01-02 09:00:00')}</wp:post_date>
	<wp:post_date_gmt>${cdata(item.date ?? '2020-01-02 03:04:05')}</wp:post_date_gmt>
	<wp:post_name>${cdata(item.slug ?? `post-${id}`)}</wp:post_name>
	<wp:status>${cdata(status)}</wp:status>
	<wp:post_parent>${item.parent ?? 0}</wp:post_parent>
	<wp:menu_order>${item.order ?? 0}</wp:menu_order>
	<wp:post_type>${cdata(type)}</wp:post_type>
	<wp:post_password>${cdata(item.password ?? '')}</wp:post_password>
	${item.file ? `<wp:attachment_url>${cdata(item.file)}</wp:attachment_url>` : ''}
	${[...terms, ...meta].join('\n')}
	${comment.repeat(item.comments ?? 0)}
</item>`;
}

export const testExport = (
	items: TestItem[],
	{ address = 'https://old.example', head = '', before = '' } = {},
) => `<?xml version="1.0" encoding="UTF-8" ?>
${before}<!-- This is a WordPress eXtended RSS file -->
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
	<title>Old &amp; good</title>
	<link>${address}</link>
	<wp:wxr_version>1.2</wp:wxr_version>
	<wp:base_site_url>${address}</wp:base_site_url>
	<wp:base_blog_url>${address}</wp:base_blog_url>
	<wp:author><wp:author_id>1</wp:author_id><wp:author_login>${cdata('anna')}</wp:author_login><wp:author_email>${cdata('anna@old.test')}</wp:author_email><wp:author_display_name>${cdata('Anna North')}</wp:author_display_name></wp:author>
	<wp:category><wp:term_id>2</wp:term_id><wp:category_nicename>${cdata('news')}</wp:category_nicename><wp:category_parent></wp:category_parent><wp:cat_name>${cdata('News')}</wp:cat_name></wp:category>
	<wp:tag><wp:term_id>3</wp:term_id><wp:tag_slug>${cdata('wood')}</wp:tag_slug><wp:tag_name>${cdata('Wood')}</wp:tag_name></wp:tag>
	${head}
	${items.map(itemOf).join('\n')}
</channel>
</rss>`;
