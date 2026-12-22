import { createHash } from "node:crypto";
import { AppError } from "../../shared/errors/app-error.js";
import { LIMITS } from "../../shared/utils/limits.js";
import { bodyFiles } from "../../shared/utils/request-model.js";
import { Collection } from "../collections/collection.model.js";
import { safeContentType } from "../executions/multipart.js";
import { StoredFile } from "./file.model.js";

// An open draft can use a file that no saved request uses yet, so a new file is
// never removed to make room.
const UNUSED_AGE_MS = 60 * 60 * 1000;

const reference = (file) => ({
	fileId: String(file._id),
	name: file.name,
	contentType: file.contentType,
	size: file.size,
	sha256: file.sha256,
});

export const fileRepository = {
	findSame: (workspaceId, { sha256, name, contentType }) => StoredFile.findOne({ workspaceId, sha256, name, contentType }, { data: 0 }).lean(),
	create: (input) => StoredFile.create(input),
	usage: async (workspaceId) => StoredFile.find({ workspaceId }, { size: 1, createdAt: 1 }).sort({ createdAt: 1 }).lean(),
	remove: (workspaceId, ids) => StoredFile.deleteMany({ workspaceId, _id: { $in: ids } }),
	load: (workspaceId, ids) => StoredFile.find({ workspaceId, _id: { $in: ids } }).lean(),
	present: (workspaceId, ids) => StoredFile.find({ workspaceId, _id: { $in: ids } }, { _id: 1, size: 1 }).lean(),
	usedIds: async (workspaceId) => {
		const collections = await Collection.find({ workspaceId }, { "requests.body": 1 }).lean();
		return new Set(collections.flatMap((collection) => (collection.requests ?? []).flatMap((request) => bodyFiles(request.body).map((file) => file.fileId))));
	},
};

export function createFileService({ repository = fileRepository, now = Date.now } = {}) {
	async function makeRoom(workspaceId, size) {
		const stored = await repository.usage(workspaceId);
		let bytes = stored.reduce((total, file) => total + file.size, 0);
		let count = stored.length;
		const full = () => bytes + size > LIMITS.filesPerWorkspaceBytes || count + 1 > LIMITS.filesPerWorkspace;
		if (!full()) return;
		const used = await repository.usedIds(workspaceId);
		const removable = [];
		for (const file of stored) {
			if (!full()) break;
			if (used.has(String(file._id)) || now() - new Date(file.createdAt).getTime() < UNUSED_AGE_MS) continue;
			removable.push(file._id);
			bytes -= file.size;
			count -= 1;
		}
		if (full())
			throw new AppError(413, "FILE_STORAGE_FULL", "This workspace has no room for more files. Remove files from saved requests, or try again in an hour: unused files are removed then.", {
				limitBytes: LIMITS.filesPerWorkspaceBytes,
				limitFiles: LIMITS.filesPerWorkspace,
			});
		await repository.remove(workspaceId, removable);
	}

	return {
		async upload({ workspaceId, profileId, name, contentType, data }) {
			if (!Buffer.isBuffer(data)) throw new AppError(400, "FILE_INVALID", "Send the file content as the request body.");
			if (data.length > LIMITS.fileBytes)
				throw new AppError(413, "FILE_TOO_LARGE", "A file is limited to 5 MiB.", { limit: LIMITS.fileBytes, actual: data.length, unit: "bytes" });
			// Only the last part of a path is kept, and control characters are removed.
			const safeName = (String(name ?? "").split(/[/\\]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, LIMITS.fileName);
			if (!safeName) throw new AppError(400, "FILE_INVALID", "The file needs a name.");
			const file = { name: safeName, contentType: safeContentType(contentType), sha256: createHash("sha256").update(data).digest("hex") };
			const existing = await repository.findSame(workspaceId, file);
			if (existing) return reference(existing);
			await makeRoom(workspaceId, data.length);
			try {
				return reference(await repository.create({ workspaceId, uploadedByProfileId: profileId, ...file, size: data.length, data }));
			} catch (error) {
				// Two uploads of the same file at the same time: the first one wins.
				if (error?.code !== 11000) throw error;
				return reference(await repository.findSame(workspaceId, file));
			}
		},
		/** The stored bytes of every file a body uses, by file identifier. */
		async forBody(workspaceId, body) {
			const used = bodyFiles(body, { sent: true }).map((file) => file.fileId).filter(Boolean);
			if (!workspaceId || used.length === 0) return new Map();
			const ids = [...new Set(used)];
			// The sizes are checked first: 100 rows of 5 MiB must not be loaded to be refused.
			const sizes = new Map((await repository.present(workspaceId, ids)).map((file) => [String(file._id), file.size]));
			const actual = used.reduce((total, id) => total + (sizes.get(String(id)) ?? 0), 0);
			if (actual > LIMITS.uploadBodyBytes)
				throw new AppError(413, "BODY_TOO_LARGE", "The files of this request exceed 10 MiB.", { limit: LIMITS.uploadBodyBytes, actual, unit: "bytes", scope: "request-body" });
			const files = await repository.load(workspaceId, ids);
			return new Map(files.map((file) => [String(file._id), { ...reference(file), data: Buffer.from(file.data.buffer ?? file.data) }]));
		},
		async missing(workspaceId, ids) {
			const present = new Set((await repository.present(workspaceId, ids)).map((file) => String(file._id)));
			return ids.filter((id) => !present.has(id));
		},
	};
}

export const fileService = createFileService();
