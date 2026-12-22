import { request } from "../../shared/api/client.js";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function formatBytes(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const fileApi = {
	upload: (file) =>
		request("/files", {
			method: "POST",
			body: file,
			headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
		}),
	missing: (fileIds) => request("/files/check", { method: "POST", body: JSON.stringify({ fileIds }) }).then((result) => result.missing),
};
