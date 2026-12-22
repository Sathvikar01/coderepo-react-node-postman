import mongoose from "mongoose";

const storedFileSchema = new mongoose.Schema(
	{
		workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
		uploadedByProfileId: { type: mongoose.Schema.Types.ObjectId, ref: "Profile", required: true },
		name: { type: String, required: true, maxlength: 255 },
		contentType: { type: String, required: true, maxlength: 200 },
		size: { type: Number, required: true },
		sha256: { type: String, required: true },
		data: { type: Buffer, required: true },
	},
	{ timestamps: true, versionKey: false },
);

// The same file under the same name is stored once in a workspace.
storedFileSchema.index({ workspaceId: 1, sha256: 1, name: 1, contentType: 1 }, { unique: true });

export const StoredFile = mongoose.model("StoredFile", storedFileSchema);
