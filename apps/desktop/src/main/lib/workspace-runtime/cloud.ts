/**
 * Cloud Workspace Runtime (ComputeSDK-backed)
 *
 * This is a placeholder implementation for a persistent cloud VM runtime.
 * It wires the WorkspaceRuntime interface but throws until a backend is configured.
 */

import { EventEmitter } from "node:events";
import type {
	TerminalCapabilities,
	TerminalManagement,
	TerminalRuntime,
	WorkspaceRuntime,
	WorkspaceRuntimeId,
} from "./types";

const CLOUD_NOT_CONFIGURED_ERROR =
	"Cloud workspace runtime is not configured. Provide cloud connection settings.";

function createNotConfiguredError() {
	return new Error(CLOUD_NOT_CONFIGURED_ERROR);
}

class CloudTerminalRuntime extends EventEmitter implements TerminalRuntime {
	readonly management: TerminalManagement;
	readonly capabilities: TerminalCapabilities;

	constructor() {
		super();
		this.capabilities = {
			persistent: true,
			coldRestore: true,
		};

		this.management = {
			listSessions: async () => {
				throw createNotConfiguredError();
			},
			killAllSessions: async () => {
				throw createNotConfiguredError();
			},
			resetHistoryPersistence: async () => {
				throw createNotConfiguredError();
			},
		};
	}

	createOrAttach: TerminalRuntime["createOrAttach"] = async () => {
		throw createNotConfiguredError();
	};

	write: TerminalRuntime["write"] = () => {
		throw createNotConfiguredError();
	};

	resize: TerminalRuntime["resize"] = () => {
		throw createNotConfiguredError();
	};

	signal: TerminalRuntime["signal"] = () => {
		throw createNotConfiguredError();
	};

	kill: TerminalRuntime["kill"] = async () => {
		throw createNotConfiguredError();
	};

	detach: TerminalRuntime["detach"] = () => {
		throw createNotConfiguredError();
	};

	clearScrollback: TerminalRuntime["clearScrollback"] = () => {
		throw createNotConfiguredError();
	};

	ackColdRestore: TerminalRuntime["ackColdRestore"] = () => {
		throw createNotConfiguredError();
	};

	getSession: TerminalRuntime["getSession"] = () => {
		return null;
	};

	killByWorkspaceId: TerminalRuntime["killByWorkspaceId"] = async () => {
		throw createNotConfiguredError();
	};

	getSessionCountByWorkspaceId: TerminalRuntime["getSessionCountByWorkspaceId"] =
		async () => {
			throw createNotConfiguredError();
		};

	refreshPromptsForWorkspace: TerminalRuntime["refreshPromptsForWorkspace"] =
		() => {
			throw createNotConfiguredError();
		};

	detachAllListeners(): void {
		this.removeAllListeners();
	}

	cleanup: TerminalRuntime["cleanup"] = async () => {
		return;
	};
}

export class CloudWorkspaceRuntime implements WorkspaceRuntime {
	readonly id: WorkspaceRuntimeId;
	readonly terminal: TerminalRuntime;
	readonly capabilities: WorkspaceRuntime["capabilities"];

	constructor() {
		this.id = "cloud";
		this.terminal = new CloudTerminalRuntime();
		this.capabilities = {
			terminal: this.terminal.capabilities,
		};
	}
}
