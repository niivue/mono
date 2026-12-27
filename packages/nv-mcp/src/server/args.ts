/**
 * Schema pieces the tool modules share, and the one-line way most tools
 * are registered: the schema's `tab` goes to the bridge and the rest of
 * the arguments go to the page's handler of the same name.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import type { ReplyShape, ToolContext } from './context'

/** Which volume a tool means: its index as where_am_i lists them, or its name. */
export const VOLUME_ARG = z
  .union([z.number().int().min(0), z.string().min(1)])
  .describe(
    'Which volume: its index as where_am_i lists them (0 is the base), or its name.',
  )

/** Which mesh a tool means: its index as list_meshes lists them, or its name. */
export const MESH_ARG = z
  .union([z.number().int().min(0), z.string().min(1)])
  .describe('Which mesh: its index as list_meshes lists them, or its name.')

/** Which signal a tool means: its index as list_signals lists them, or its name. */
export const SIGNAL_ARG = z
  .union([z.number().int().min(0), z.string().min(1)])
  .describe('Which signal: its index as list_signals lists them, or its name.')

/** The name of something loaded by URL, which may also tell its format. */
export const NAME_ARG = z
  .string()
  .optional()
  .describe(
    'A filename including the format for extensionless URLs, or a display name.',
  )

/** A point, three numbers. */
export function triple(description: string) {
  return z.array(z.number()).length(3).describe(description)
}

/** A colour: red, green and blue 0 to 1, and alpha when given. */
export function rgba(description: string) {
  return z
    .array(z.number().min(0).max(1))
    .min(3)
    .max(4)
    .describe(
      `${description} [red, green, blue] or [red, green, blue, alpha], each 0 to 1.`,
    )
}

/**
 * The schema of a tool's arguments, as the server checks them: the shape,
 * and nothing besides. An argument the tool does not take is refused by
 * name, where a loose object would drop it and the agent would read
 * success for a call that changed nothing.
 */
export function strict<S extends z.ZodRawShape>(shape: S) {
  return z.strictObject(shape)
}

/** How a simple tool is registered: its words, its schema, and how its reply is shaped. */
export interface SimpleTool extends ReplyShape {
  title: string
  description: string
  inputSchema: z.ZodRawShape
  readOnly?: boolean
}

/** Registers a tool whose arguments go to the page's handler of the same name. */
export function registerSimple(
  server: McpServer,
  context: ToolContext,
  name: string,
  { title, description, inputSchema, readOnly, ...shape }: SimpleTool,
): void {
  server.registerTool(
    name,
    {
      title,
      description,
      inputSchema: strict(inputSchema),
      ...(readOnly ? { annotations: { readOnlyHint: true } } : {}),
    },
    async (args: { tab?: string } & Record<string, unknown>) => {
      const { tab, ...params } = args
      return context.answer(name, params, { tab, ...shape })
    },
  )
}

/** A lead that says where the crosshair moved, from the page's description. */
export function moved(result: unknown): string | undefined {
  const said = (result as { description?: string })?.description
  return said ? `Moved to ${said}` : undefined
}

/** A lead that names what a handler reports under `key`, when it has a name. */
export function named(key: string, verb: string) {
  return (result: unknown): string | undefined => {
    const item = (result as Record<string, { name?: unknown }>)?.[key]
    return typeof item?.name === 'string' ? `${verb} ${item.name}.` : undefined
  }
}

/** The global camera, as set_camera's `global` and set_instances' `camera` take it. */
export const GLOBAL_CAMERA_ARG = z.object({
  position: triple(
    'Where the camera is, in scene units: the units instance positions are in.',
  ),
  yaw: z
    .number()
    .optional()
    .describe(
      'Degrees the camera turns left (negative) or right (positive) from looking down -z. 0 otherwise.',
    ),
  pitch: z
    .number()
    .min(-90)
    .max(90)
    .optional()
    .describe('Degrees the camera looks up (positive) or down. 0 otherwise.'),
  fov: z
    .number()
    .gt(0)
    .lt(180)
    .optional()
    .describe('The vertical field of view, degrees. 55 otherwise.'),
  near: z
    .number()
    .positive()
    .optional()
    .describe('The nearest distance drawn. 0.1 otherwise.'),
  far: z
    .number()
    .positive()
    .optional()
    .describe('The farthest distance drawn. 900 otherwise.'),
})
