/**
 * @niivue/nv-mcp/server: the server side.
 *
 * `startServer` runs the whole thing, under Bun; `Bridge`, `buildServer` and the tool
 * helpers are exported for an app that wires its own HTTP, and for tests.
 */

// biome-ignore lint/performance/noBarrelFile: package entry point
export { CALL_TIMEOUT_MS } from '../protocol'
export type {
  AppSocket,
  BridgeOptions,
  CallResult,
  ResetReport,
  TabInfo,
  TabListing,
} from './bridge'
export { Bridge, NO_APP, RETURN_GRACE_MS } from './bridge'
export type {
  AnswerOptions,
  Extension,
  ReplyShape,
  ToolContext,
  ToolReply,
} from './context'
export {
  failure,
  reloadNotice,
  reply,
  TAB_ARG,
  tabAddress,
  toolContext,
} from './context'
export type { RunningServer, ServerOptions } from './http'
export { DEFAULT_HOST, DEFAULT_PORT, startServer } from './http'
export {
  buildServer,
  CORE_SCHEMAS,
  CUT_NAMES,
  PLANE_NAMES,
  registerCoreTools,
} from './tools'
