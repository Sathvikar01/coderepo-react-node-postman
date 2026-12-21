import mongoose from "mongoose";
import { AppError } from "../../shared/errors/app-error.js";
import { recordWorkspaceActivity } from "../workspaces/workspace-activity.js";
import { assertScopeCapability, resolveScope } from "../workspaces/workspace-scope.js";

const globalsSchema = new mongoose.Schema(
	{
		workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true, unique: true },
		updatedByProfileId: { type: mongoose.Schema.Types.ObjectId, ref: "Profile", default: null },
		// As in an environment, a secret is stored only as its alias.
		variables: { type: [mongoose.Schema.Types.Mixed], default: [] },
		revision: { type: Number, required: true, default: 0 },
	},
	{ timestamps: true, versionKey: false, minimize: false },
);

export const WorkspaceGlobals = mongoose.model("WorkspaceGlobals", globalsSchema);

export const globalsRepository = {
	find: (workspaceId) => WorkspaceGlobals.findOne({ workspaceId }).lean(),
	replace: (workspaceId, expectedRevision, input) =>
		WorkspaceGlobals.findOneAndUpdate(
			{ workspaceId, revision: expectedRevision },
			{ $set: { ...input, revision: expectedRevision + 1 } },
			// The first save creates the record. The unique index makes a second one fail.
			{ new: true, upsert: expectedRevision === 0, runValidators: true },
		).lean(),
};

const present = (record) => ({ variables: record?.variables ?? [], revision: record?.revision ?? 0 });

export function createGlobalsService({ repository = globalsRepository, record = recordWorkspaceActivity } = {}) {
	return {
		async get(scope) {
			const resolved = await resolveScope(scope);
			assertScopeCapability(resolved, "read");
			return present(await repository.find(resolved.workspaceId));
		},
		/** The variables a send in this workspace can use. Null outside a workspace, for example in the CLI. */
		async forExecution(workspaceId) {
			return workspaceId ? present(await repository.find(workspaceId)) : null;
		},
		async replace(scope, expectedRevision, variables) {
			const resolved = await resolveScope(scope);
			assertScopeCapability(resolved, "writeEnvironments");
			let updated = null;
			try {
				updated = await repository.replace(resolved.workspaceId, expectedRevision, { variables, updatedByProfileId: resolved.actorProfileId });
			} catch (error) {
				if (error?.code !== 11000) throw error;
			}
			if (!updated)
				throw new AppError(409, "GLOBALS_REVISION_CONFLICT", "The global variables changed since they were loaded. Reload before saving.", {
					expectedRevision,
					currentRevision: present(await repository.find(resolved.workspaceId)).revision,
				});
			await record({
				workspaceId: resolved.workspaceId,
				actorProfileId: resolved.actorProfileId,
				action: "globals.updated",
				targetType: "workspace",
				targetId: resolved.workspaceId,
				targetLabel: "Global variables",
				previousRevision: expectedRevision,
				newRevision: updated.revision,
				summary: "Global variables saved",
			});
			return present(updated);
		},
	};
}

export const globalsService = createGlobalsService();
