// Turns a captured response body into a file that the user can save.

const EXTENSIONS = [
	[/json/, "json"],
	[/html/, "html"],
	[/svg/, "svg"],
	[/xml/, "xml"],
	[/csv/, "csv"],
	[/yaml/, "yaml"],
	[/javascript/, "js"],
	[/css/, "css"],
	[/^text\//, "txt"],
	[/^application\/pdf/, "pdf"],
	[/^application\/zip/, "zip"],
	[/^image\/jpeg/, "jpg"],
	[/^image\/(png|gif|webp|bmp|avif)/, null],
];

function extensionFor(mediaType) {
	const type = mediaType.toLowerCase();
	for (const [pattern, extension] of EXTENSIONS) {
		const match = type.match(pattern);
		if (match) return extension ?? match[1];
	}
	return "bin";
}

/** The server chooses this name, so it may hold a path or characters that a file system refuses. */
function safeName(name) {
	const last = String(name).split(/[\\/]/).pop();
	return [...last]
		.map((character) => (character.charCodeAt(0) < 32 || '<>:"|?*'.includes(character) ? "_" : character))
		.join("")
		.replace(/^\.+/, "")
		.trim()
		.slice(0, 120);
}

function dispositionName(headers) {
	const value = headers.find((header) => header.name.toLowerCase() === "content-disposition")?.value ?? "";
	const extended = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
	if (extended) {
		try {
			return decodeURIComponent(extended.trim());
		} catch {
			// Use the plain name below.
		}
	}
	return value.match(/filename\s*=\s*"([^"]*)"/i)?.[1] ?? value.match(/filename\s*=\s*([^;"]+)/i)?.[1]?.trim() ?? "";
}

function urlName(url) {
	try {
		return decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "");
	} catch {
		return "";
	}
}

export function responseFileName(response) {
	const extension = extensionFor(response?.body?.mediaType || response?.contentType || "");
	const given = safeName(dispositionName(response?.headers ?? []));
	if (given) return given;
	const fromUrl = safeName(urlName(response?.executedUrl ?? ""));
	if (!fromUrl) return `response.${extension}`;
	return /\.[A-Za-z0-9]{1,8}$/.test(fromUrl) ? fromUrl : `${fromUrl}.${extension}`;
}

/** Why the body cannot be saved, or null. A cut body must not look like the whole file. */
export function downloadProblem(body) {
	if (!body?.value) return "There is no body to download";
	if (body.truncated) return "Tracer has only a part of this body. Send the request again";
	return null;
}

export function responseBytes(body) {
	if (body.encoding !== "base64") return new TextEncoder().encode(body.value);
	return Uint8Array.from(atob(body.value), (character) => character.charCodeAt(0));
}
