/**
 * @nexus/adapters: how coding agents and Nexus reach each other.
 *
 * - Intake (HV-060): an MCP server that lets Claude Code, Codex or Qoder propose goals as drafts
 *   and read their status. It cannot confirm, approve or sign off anything.
 * - Teachers (HV-059): run those same CLIs headlessly as an employee's teacher brain, behind
 *   `AgentRunnerPort`.
 * - Link (HV-125): the MCP registration and the instruction block that put the intake server in
 *   front of an agent and tell it which prompts belong to the company.
 */
export {
  CODING_AGENT_TAINT,
  INTAKE_TOOLS,
  MAX_GOAL_TEXT,
  createIntakeServer,
  serveIntakeOverStdio,
  type IntakeApi,
  type IntakeServerOptions,
  type IntakeToolName,
} from "./intake/server";

export {
  AGENT_TARGETS,
  BLOCK_BEGIN,
  BLOCK_END,
  LEGACY_BLOCK_BEGIN,
  LEGACY_BLOCK_END,
  LEGACY_SERVER_NAME,
  LinkError,
  SERVER_NAME,
  codexToml,
  nexusMcpEntry,
  instructionBlock,
  isAgentTarget,
  mergeInstructionBlock,
  mergeMcpJson,
  type AgentTarget,
  type McpServerEntry,
  type MergeResult,
  type SelfCommand,
} from "./link/agents";

export { locateCli, type LocateOptions } from "./teacher/locate";
export { runProcess, type ProcessOptions, type ProcessResult } from "./teacher/process";
export {
  PROFILES,
  TEACHER_PROVIDERS,
  claudeCode,
  codex,
  microsToUsdString,
  qoder,
  usdToMicros,
  type Invocation,
  type ParsedOutput,
  type TeacherProfile,
  type TeacherProvider,
  type TeacherRequest,
} from "./teacher/profiles";
export {
  TeacherRunner,
  type RecordingDecisionLike,
  type TeacherRunRecord,
  type TeacherRunnerOptions,
} from "./teacher/runner";

export {
  CLOUD_KEYS,
  detectAll,
  findOnPath,
  type DetectOptions,
  type Detected,
  type DetectedKind,
} from "./detect";

export {
  addUserEntry,
  entryState,
  lineDiff,
  removeUserEntry,
  userConfigTarget,
  type EntryState,
  type UserConfigFormat,
  type UserConfigPaths,
  type UserConfigTarget,
} from "./link/user-config";
