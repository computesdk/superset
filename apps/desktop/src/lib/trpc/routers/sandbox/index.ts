import fs from "node:fs/promises";
import path from "node:path";
import { projects, workspaces } from "@superset/local-db";
import { TRPCError } from "@trpc/server";
import { compute } from "computesdk";
import { eq } from "drizzle-orm";
import fg from "fast-glob";
import { localDb } from "main/lib/local-db";
import { quote } from "shell-quote";
import { z } from "zod";
import { publicProcedure, router } from "..";
import { assertWorkspaceUsable } from "../workspaces/utils/usability";
import { getWorkspacePath } from "../workspaces/utils/worktree";

const DEFAULT_IGNORE_PATTERNS = [
	"**/node_modules/**",
	"**/.git/**",
	"**/dist/**",
	"**/build/**",
	"**/.next/**",
	"**/.turbo/**",
	"**/coverage/**",
	"**/*.log",
];

const DEFAULT_TARGET_PATH = "/project";
const DEFAULT_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function toSandboxPath({
	targetPath,
	relativePath,
}: {
	targetPath: string;
	relativePath: string;
}) {
	const normalized = relativePath.split(path.sep).join(path.posix.sep);
	return path.posix.join(targetPath, normalized);
}

async function uploadWorkspaceToSandbox({
	sandbox,
	sourcePath,
	targetPath,
	ignore,
}: {
	sandbox: Awaited<ReturnType<typeof compute.sandbox.create>>;
	sourcePath: string;
	targetPath: string;
	ignore: string[];
}) {
	await sandbox.runCommand(`mkdir -p ${quote([targetPath])}`);

	const directoryEntries = await fg("**/*", {
		cwd: sourcePath,
		dot: true,
		onlyDirectories: true,
		followSymbolicLinks: false,
		suppressErrors: true,
		ignore,
	});

	for (const relativePath of directoryEntries) {
		const sandboxDirPath = toSandboxPath({ targetPath, relativePath });
		await sandbox.runCommand(`mkdir -p ${quote([sandboxDirPath])}`);
	}

	const fileEntries = await fg("**/*", {
		cwd: sourcePath,
		dot: true,
		onlyFiles: true,
		followSymbolicLinks: false,
		suppressErrors: true,
		ignore,
	});

	let uploadedFiles = 0;
	let skippedFiles = 0;

	for (const relativePath of fileEntries) {
		const fullPath = path.join(sourcePath, relativePath);
		const stats = await fs.stat(fullPath);
		if (stats.size > MAX_FILE_BYTES) {
			skippedFiles += 1;
			continue;
		}
		const content = await fs.readFile(fullPath);
		const sandboxFilePath = toSandboxPath({ targetPath, relativePath });
		await sandbox.filesystem.writeFile(sandboxFilePath, content);
		uploadedFiles += 1;
	}

	return { uploadedFiles, skippedFiles, totalFiles: fileEntries.length };
}

function resolveSandboxIdentity({
	workspaceName,
	branch,
	projectName,
}: {
	workspaceName: string | null;
	branch: string;
	projectName: string;
}) {
	const baseName = workspaceName || branch || projectName;
	const sanitized = baseName
		.trim()
		.replace(/\s+/g, "-")
		.replace(/[^a-zA-Z0-9-_]/g, "");
	return sanitized || "workspace";
}

export const createSandboxRouter = () => {
	return router({
		createFromWorkspace: publicProcedure
			.input(
				z.object({
					workspaceId: z.string(),
					targetPath: z.string().optional(),
					ignore: z.array(z.string()).optional(),
					timeoutMs: z.number().optional(),
					tokenExpiresIn: z.number().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				if (!process.env.COMPUTESDK_API_KEY) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "COMPUTESDK_API_KEY is not set",
					});
				}

				const workspace = localDb
					.select()
					.from(workspaces)
					.where(eq(workspaces.id, input.workspaceId))
					.get();
				if (!workspace) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Workspace not found",
					});
				}

				const workspacePath = getWorkspacePath(workspace);
				if (workspace.type === "worktree") {
					assertWorkspaceUsable(input.workspaceId, workspacePath ?? undefined);
				}

				if (!workspacePath) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "Workspace path not found",
					});
				}

				const project = localDb
					.select()
					.from(projects)
					.where(eq(projects.id, workspace.projectId))
					.get();

				const name = resolveSandboxIdentity({
					workspaceName: workspace.name ?? null,
					branch: workspace.branch,
					projectName: project?.name ?? "project",
				});
				const namespace = project?.id ?? workspace.projectId;
				const timeout = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
				const targetPath = input.targetPath ?? DEFAULT_TARGET_PATH;
				const ignore = [...DEFAULT_IGNORE_PATTERNS, ...(input.ignore ?? [])];

				let sandbox: Awaited<ReturnType<typeof compute.sandbox.create>>;
				try {
					sandbox = await compute.sandbox.findOrCreate({
						name,
						namespace,
						timeout,
					});
				} catch (error) {
					console.warn(
						"[sandbox/createFromWorkspace] findOrCreate failed",
						error,
					);
					sandbox = await compute.sandbox.create({ timeout });
				}

				const uploadStats = await uploadWorkspaceToSandbox({
					sandbox,
					sourcePath: workspacePath,
					targetPath,
					ignore,
				});

				const session = await sandbox.sessionToken.create({
					description: `Superset sandbox for ${name}`,
					expiresIn: input.tokenExpiresIn ?? 60 * 60,
				});

				let magicLinkUrl: string | null = null;
				try {
					const link = await sandbox.magicLink.create({ redirectUrl: "/" });
					magicLinkUrl = link.url;
				} catch (error) {
					console.warn(
						"[sandbox/createFromWorkspace] magic link failed",
						error,
					);
				}

				return {
					sandboxId: sandbox.sandboxId,
					sandboxUrl: sandbox.url,
					sessionToken: session.token,
					sessionExpiresAt: session.expiresAt,
					magicLinkUrl,
					upload: uploadStats,
				};
			}),
	});
};

export type SandboxRouter = ReturnType<typeof createSandboxRouter>;
