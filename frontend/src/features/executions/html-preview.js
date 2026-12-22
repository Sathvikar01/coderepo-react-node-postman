// A response is untrusted. The preview shows it without scripts, without access
// to Tracer and without the network:
// - the iframe has an empty `sandbox`, so there is no script, form, popup or same-origin access;
// - the policy below stops remote images, styles, fonts and frames, so a page cannot report that it was opened;
// - links open in a new window, which the sandbox blocks, so a click never leaves the preview.

export const PREVIEW_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
export const PREVIEW_SANDBOX = "";

const RASTER = /^image\/(png|jpeg|gif|webp|bmp|avif)\b/i;

export function previewKind(body) {
	if (!body?.value || body.truncated) return null;
	if (body.encoding === "utf8" && /html/i.test(body.mediaType ?? "")) return "html";
	if (body.encoding === "base64" && RASTER.test(body.mediaType ?? "")) return "image";
	return null;
}

export function previewDocument(html, parser = new DOMParser()) {
	const document = parser.parseFromString(html, "text/html");
	for (const element of document.querySelectorAll('base, meta[http-equiv="refresh" i], meta[http-equiv="content-security-policy" i]')) element.remove();
	for (const link of document.querySelectorAll("a[href], area[href]")) link.setAttribute("target", "_blank");
	const policy = document.createElement("meta");
	policy.setAttribute("http-equiv", "Content-Security-Policy");
	policy.setAttribute("content", PREVIEW_POLICY);
	document.head.prepend(policy);
	return `<!doctype html>${document.documentElement.outerHTML}`;
}

export const imageSource = (body) => `data:${body.mediaType.split(";")[0].trim()};base64,${body.value}`;
