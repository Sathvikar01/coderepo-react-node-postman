import { describe, expect, test } from "bun:test";
import { LIMITS } from "../../shared/utils/limits.js";
import { createFileService } from "./file.service.js";

const DAY = 24 * 60 * 60 * 1000;

function memory({ stored = [], used = [] } = {}) {
	const files = [...stored];
	let next = 1;
	return {
		files,
		findSame: async (workspaceId, { sha256, name }) => files.find((file) => file.sha256 === sha256 && file.name === name) ?? null,
		create: async (input) => {
			const file = { _id: String(next++).padStart(24, "0"), createdAt: new Date(), ...input };
			files.push(file);
			return file;
		},
		usage: async () => files,
		remove: async (workspaceId, ids) => ids.forEach((id) => files.splice(files.findIndex((file) => file._id === id), 1)),
		usedIds: async () => new Set(used),
		load: async (workspaceId, ids) => files.filter((file) => ids.includes(file._id)),
		present: async (workspaceId, ids) => files.filter((file) => ids.includes(file._id)),
	};
}
const upload = (service, overrides = {}) => service.upload({ workspaceId: "w", profileId: "p", name: "a.txt", contentType: "text/plain", data: Buffer.from("hello"), ...overrides });

describe("file service", () => {
	test("stores a file once and gives its bytes to a body", async () => {
		const repository = memory();
		const service = createFileService({ repository });
		const file = await upload(service);
		expect(await upload(service)).toEqual(file);
		expect(repository.files).toHaveLength(1);
		const loaded = await service.forBody("w", { mode: "binary", file });
		expect(loaded.get(file.fileId).data.toString()).toBe("hello");
		expect(await service.missing("w", [file.fileId, "f".repeat(24)])).toEqual(["f".repeat(24)]);
	});

	test("refuses files over 10 MiB in total before it loads them", async () => {
		const id = "a".repeat(24);
		const repository = { ...memory({ stored: [{ _id: id, size: LIMITS.fileBytes }] }), load: () => { throw new Error("must not load"); } };
		const rows = (enabled) => Array.from({ length: 3 }, () => ({ type: "file", enabled, file: { fileId: id } }));
		const forBody = (list) => createFileService({ repository }).forBody("w", { mode: "formdata", rows: list });
		await expect(forBody(rows(true))).rejects.toMatchObject({ code: "BODY_TOO_LARGE", details: { actual: 3 * LIMITS.fileBytes } });
		// A disabled row is not sent, so its file is not loaded.
		expect((await forBody(rows(false))).size).toBe(0);
	});

	test("keeps only a safe file name and content type", async () => {
		const service = createFileService({ repository: memory() });
		expect(await upload(service, { name: "../../etc/pa\u0000ss\r\nwd", contentType: "text/html\r\nX: 1" })).toMatchObject({ name: "passwd", contentType: "application/octet-stream" });
		await expect(upload(service, { name: "/" })).rejects.toMatchObject({ code: "FILE_INVALID" });
	});

	test("refuses a file over 5 MiB", async () => {
		await expect(upload(createFileService({ repository: memory() }), { data: Buffer.alloc(LIMITS.fileBytes + 1) })).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
	});

	test("makes room with old unused files only", async () => {
		const file = (id, age) => ({ _id: id, size: LIMITS.filesPerWorkspaceBytes / 2, createdAt: new Date(Date.now() - age), sha256: id, name: id });
		const repository = memory({ stored: [file("used", 9 * DAY), file("old", 2 * DAY)], used: ["used"] });
		await upload(createFileService({ repository }));
		expect(repository.files.map((entry) => entry._id)).not.toContain("old");
		const full = memory({ stored: [file("used", 9 * DAY), file("new", 1000)], used: ["used"] });
		await expect(upload(createFileService({ repository: full }))).rejects.toMatchObject({ code: "FILE_STORAGE_FULL" });
		expect(full.files).toHaveLength(2);
	});
});
