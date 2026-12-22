/** Saves data as a file. The generic type makes the browser save it, not open it. */
export function downloadFile(name, data, type = "application/octet-stream") {
	const url = URL.createObjectURL(new Blob([data], { type }));
	const anchor = document.createElement("a");
	anchor.download = name;
	anchor.href = url;
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
