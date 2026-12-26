/** Not needed on a page, but a picture is nothing without it. */
const withNamespace = (svg: string) =>
	/<svg[^>]*\sxmlns=/.test(svg)
		? svg
		: svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');

/** Code of SVG can have scripts. In a picture a browser does not run them. */
export const svgPicture = (svg: string) =>
	`data:image/svg+xml,${encodeURIComponent(withNamespace(svg))}`;
