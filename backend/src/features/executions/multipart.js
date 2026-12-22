import { createHash } from "node:crypto";

// As in the HTML standard: these three characters would end the quoted value.
const escapeName = (value) => String(value).replaceAll("\r", "%0D").replaceAll("\n", "%0A").replaceAll('"', "%22");
const CONTENT_TYPE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+\/[!#$%&'*+\-.^_`|~0-9A-Za-z]+(?:\s*;[^\r\n]*)?$/;

export function safeContentType(value) {
	const type = String(value ?? "").trim();
	return CONTENT_TYPE.test(type) ? type : "application/octet-stream";
}

/**
 * Encodes parts as multipart/form-data. The boundary comes from the content, so the
 * same request always gives the same bytes and the same receipt fingerprint.
 */
export function encodeMultipart(parts) {
	const hash = createHash("sha256");
	for (const part of parts) {
		hash.update(`${part.name.length}:${part.name}:${part.filename ?? ""}:${part.data.length}:`);
		hash.update(part.data);
	}
	const boundary = `----TracerFormBoundary${hash.digest("hex").slice(0, 32)}`;
	const chunks = [];
	for (const part of parts) {
		const file = part.filename === undefined ? "" : `; filename="${escapeName(part.filename)}"`;
		const type = part.filename === undefined ? "" : `Content-Type: ${safeContentType(part.contentType)}\r\n`;
		chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(part.name)}"${file}\r\n${type}\r\n`, "utf8"));
		chunks.push(part.data, Buffer.from("\r\n"));
	}
	chunks.push(Buffer.from(`--${boundary}--\r\n`));
	return { bytes: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}
