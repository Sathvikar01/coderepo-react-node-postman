import { useId, useRef, useState } from "react";
import { FileUp, Paperclip, X } from "lucide-react";
import { Button, IconButton, Spinner } from "../../shared/ui/index.js";
import { fileApi, formatBytes, MAX_FILE_BYTES } from "./file.api.js";

/**
 * Chooses one file, uploads it and gives its reference to `onChange`.
 * `large` adds a drop area for a body that is only a file.
 */
export function FilePicker({ file, label, large = false, missing = false, onChange }) {
	const inputReference = useRef(null);
	const [pending, setPending] = useState(null);
	const [error, setError] = useState("");
	const [over, setOver] = useState(false);
	const errorId = useId();

	const take = async (chosen) => {
		if (!chosen) return;
		setError("");
		if (chosen.size > MAX_FILE_BYTES) {
			setError(`${chosen.name} is ${formatBytes(chosen.size)}. A file can have at most 5 MB.`);
			return;
		}
		setPending(chosen.name);
		try {
			onChange(await fileApi.upload(chosen));
		} catch (caught) {
			setError(caught.message);
		} finally {
			setPending(null);
		}
	};
	const browse = () => inputReference.current?.click();
	const problem = error || (missing ? "This file is no longer stored. Choose it again." : "");

	return (
		<div
			className={large ? "filepick filepick--large" : "filepick"}
			data-over={over || undefined}
			onDragLeave={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) setOver(false);
			}}
			onDragOver={(event) => {
				if (![...event.dataTransfer.types].includes("Files")) return;
				event.preventDefault();
				setOver(true);
			}}
			onDrop={(event) => {
				event.preventDefault();
				setOver(false);
				take(event.dataTransfer.files[0]);
			}}
		>
			<input
				aria-label={label}
				className="sr-only"
				data-testid="file-input"
				ref={inputReference}
				tabIndex={-1}
				type="file"
				onChange={(event) => {
					take(event.target.files[0]);
					event.target.value = "";
				}}
			/>
			{pending ? (
				<span className="filepick__state" role="status">
					<Spinner size={14} />
					<span className="filepick__name">Uploading {pending}</span>
				</span>
			) : file ? (
				<span className="filepick__state">
					<button aria-describedby={problem ? errorId : undefined} className="filepick__file" title={`${file.name}. Choose another file`} type="button" onClick={browse}>
						<Paperclip aria-hidden="true" size={14} strokeWidth={1.75} />
						<span className="filepick__name">{file.name}</span>
						<span className="filepick__size num">{formatBytes(file.size)}</span>
					</button>
					<IconButton icon={X} label={`Remove ${file.name}`} size="sm" onClick={() => onChange(null)} />
				</span>
			) : (
				<span className="filepick__state">
					<Button aria-describedby={problem ? errorId : undefined} icon={FileUp} size="sm" onClick={browse}>
						Choose file
					</Button>
					<span className="filepick__hint">{large ? "or drop it here. 5 MB at most." : "or drop it here"}</span>
				</span>
			)}
			{problem && (
				<p className="field__error" id={errorId} role="alert">
					{problem}
				</p>
			)}
		</div>
	);
}
