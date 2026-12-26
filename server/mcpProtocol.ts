export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const
export const DEFAULT_PROTOCOL_VERSION = '2025-03-26'

export const MCP_SERVER_INFO = {
  name: 'pjsk-3dviewer-mcp',
  version: '0.1.0',
} as const

export const MCP_INSTRUCTIONS = [
  'Controls a live local PJSK 3D Character Viewer stage (single-frame static posing, builtin motion playback/scrubbing, 55-channel facial expressions, dual-mode gaze, and read-only stage screenshots).',
  'Always call get_stage_state first to inspect the loaded character, available full-body pose presets, hand gestures, expression presets, humanoid bone list, and anatomical T-Pose axis sign conventions.',
  'All bone rotations in apply_character_pose use bind-relative XYZ Euler degrees where [0, 0, 0] is the bone rest T-Pose.',
  'After making major pose or expression changes, call get_stage_screenshot to visually verify framing, limb posture, and clipping.',
].join(' ')

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: {
    code: number
    message: string
    data?: unknown
  }
}

export type McpContentItem =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

export interface McpToolResult {
  content: McpContentItem[]
  isError?: boolean
}

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_stage_state',
    description:
      'Read-only inspection of the live 3D stage: loaded character, costume, motion playback state, current bone overrides (as bind-relative XYZ Euler degrees), active expression & gaze, plus full catalogs of body pose presets, hand gestures, expression presets, blendshape channels, humanoid bones, and T-Pose anatomical axis signs.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'control_builtin_motion',
    description:
      'Control the character builtin game motion library: switch phase (intro/loop/rest), play/pause, scrub to an exact timestamp, adjust playback speed, toggle phase loop lock, or borrow body/face motions from another character.',
    inputSchema: {
      type: 'object',
      properties: {
        phase: {
          type: 'string',
          enum: ['intro', 'loop', 'rest'],
          description: 'Switch motion phase: intro, loop, or static T-Pose rest.',
        },
        playing: {
          type: 'boolean',
          description: 'Play (true) or pause (false) motion playback.',
        },
        scrubTimeSec: {
          type: 'number',
          minimum: 0,
          description: 'Pause and jump directly to a specific second in the active motion phase.',
        },
        playbackRate: {
          type: 'number',
          minimum: 0.25,
          maximum: 2,
          description: 'Motion playback speed multiplier (0.25 to 2.0).',
        },
        loopCurrentPhase: {
          type: 'boolean',
          description: 'Lock looping on the current phase (e.g. loop intro continuously).',
        },
        bodyMotionSource: {
          oneOf: [
            { type: 'string', enum: ['self'] },
            {
              type: 'object',
              properties: {
                characterId: { type: 'integer', minimum: 1 },
                unit: { type: 'string' },
              },
              required: ['characterId', 'unit'],
              additionalProperties: false,
            },
          ],
          description: 'Use self body motion or borrow from another character role.',
        },
        faceMotionSource: {
          oneOf: [
            { type: 'string', enum: ['self', 'follow-body'] },
            {
              type: 'object',
              properties: {
                characterId: { type: 'integer', minimum: 1 },
                unit: { type: 'string' },
              },
              required: ['characterId', 'unit'],
              additionalProperties: false,
            },
          ],
          description: 'Use self face motion, follow-body, or borrow from another character role.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'apply_character_pose',
    description:
      'Apply a static target pose to the character with smooth Slerp/Lerp transition and single-step Ctrl+Z undo support. Combines optional full-body pose preset, hand gesture macros, bind-relative Euler bone adjustments (replace or additive), hip offset, sagittal mirroring, and optional expression + gaze.',
    inputSchema: {
      type: 'object',
      properties: {
        baseMode: {
          type: 'string',
          enum: ['rest', 'freeze-current', 'overlay-playing'],
          description:
            'Base motion handling: "rest" (default, switches to clean T-Pose rest), "freeze-current" (pauses current motion frame and overlays), or "overlay-playing" (keeps motion playing underneath).',
        },
        bodyPresetId: {
          type: 'string',
          description:
            'Optional full-body pose preset ID (e.g. t-pose, natural-stand, hands-on-hips, wave-hello, peace-pose, crossed-arms, idol-point).',
        },
        leftHandGesture: {
          type: 'string',
          enum: ['natural', 'fist', 'open', 'peace', 'point', 'hold-mic'],
          description: 'Optional left hand finger gesture macro.',
        },
        rightHandGesture: {
          type: 'string',
          enum: ['natural', 'fist', 'open', 'peace', 'point', 'hold-mic'],
          description: 'Optional right hand finger gesture macro.',
        },
        bones: {
          type: 'object',
          description:
            'Map of humanoid bone name (e.g. Right_Arm, Right_Elbow, Head) to bind-relative XYZ Euler degrees.',
          additionalProperties: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              z: { type: 'number' },
              mode: {
                type: 'string',
                enum: ['replace', 'add'],
                description: '"replace" sets absolute bind-relative Euler; "add" increments current Euler.',
              },
            },
            additionalProperties: false,
          },
        },
        hipOffset: {
          type: 'array',
          items: { type: 'number' },
          minItems: 3,
          maxItems: 3,
          description: 'Optional [x, y, z] translation offset for Hip root bone (meters).',
        },
        mirror: {
          type: 'string',
          enum: ['left-to-right', 'right-to-left', 'flip'],
          description: 'Optional sagittal pose mirroring applied after bone adjustments.',
        },
        expressionPresetId: {
          type: 'string',
          description: 'Optional 14-preset facial expression ID to apply alongside the pose.',
        },
        expressionOverrides: {
          type: 'object',
          description: 'Optional per-channel facial blendshape weights (0..1).',
          additionalProperties: { type: 'number', minimum: 0, maximum: 1 },
        },
        gaze: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['off', 'camera', 'manual'] },
            yaw: { type: 'number', minimum: -45, maximum: 45 },
            pitch: { type: 'number', minimum: -30, maximum: 30 },
            headFollowWeight: { type: 'number', minimum: 0, maximum: 1 },
          },
          additionalProperties: false,
        },
        transitionMs: {
          type: 'number',
          minimum: 0,
          maximum: 3000,
          description: 'Smooth interpolation duration in milliseconds (default 350).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_expression_and_gaze',
    description:
      'Adjust facial expression presets, individual blendshape channels (0..1 or null to clear), and eye/head gaze without modifying body bones.',
    inputSchema: {
      type: 'object',
      properties: {
        presetId: {
          type: 'string',
          description: 'Optional expression preset ID from get_stage_state.',
        },
        overrides: {
          type: 'object',
          description:
            'Map of blendshape channel name to weight (0..1), or null to clear that channel override.',
          additionalProperties: {
            oneOf: [
              { type: 'number', minimum: 0, maximum: 1 },
              { type: 'null' },
            ],
          },
        },
        clearExistingOverrides: {
          type: 'boolean',
          description: 'Clear previous expression channel overrides before applying new ones.',
        },
        gazeMode: {
          type: 'string',
          enum: ['off', 'camera', 'manual'],
        },
        gazeYaw: {
          type: 'number',
          minimum: -45,
          maximum: 45,
        },
        gazePitch: {
          type: 'number',
          minimum: -30,
          maximum: 30,
        },
        headFollowWeight: {
          type: 'number',
          minimum: 0,
          maximum: 1,
        },
        transitionMs: {
          type: 'number',
          minimum: 0,
          maximum: 3000,
          description: 'Smooth interpolation duration in milliseconds (default 250).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'reset_character_pose',
    description:
      'Reset bone overrides, facial expressions, motion playback, or all studio pose/expression state back to defaults with smooth transition.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['bones', 'expression', 'motion', 'all'],
          description: 'Which portion of state to reset.',
        },
        transitionMs: {
          type: 'number',
          minimum: 0,
          maximum: 3000,
          description: 'Smooth interpolation duration in milliseconds (default 300).',
        },
      },
      required: ['scope'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_stage_screenshot',
    description:
      'Capture a read-only in-memory PNG screenshot of the live 3D stage (gizmos and overlays hidden, zero disk writes) for visual self-inspection.',
    inputSchema: {
      type: 'object',
      properties: {
        scale: {
          type: 'number',
          enum: [0.5, 1],
          description: 'Render scale multiplier (default 1; use 0.5 for lighter token usage).',
        },
        transparent: {
          type: 'boolean',
          description: 'Use transparent PNG background (default false).',
        },
      },
      additionalProperties: false,
    },
  },
]

const TOOL_NAMES = new Set(MCP_TOOLS.map((t) => t.name))

export function isKnownMcpTool(name: string): boolean {
  return TOOL_NAMES.has(name)
}

/**
 * Validates that an HTTP Host header refers strictly to loopback (`127.0.0.1`, `localhost`, or `[::1]`).
 */
export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false
  const trimmed = hostHeader.trim().toLowerCase()
  if (trimmed.startsWith('[')) {
    return trimmed === '[::1]' || trimmed.startsWith('[::1]:')
  }
  const hostname = trimmed.split(':')[0]
  return hostname === '127.0.0.1' || hostname === 'localhost'
}

/**
 * Validates that an HTTP Origin header (when present) refers strictly to loopback.
 */
export function isLoopbackOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false
  try {
    const parsed = new URL(originHeader)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}

export type ToolCallExecutor = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<McpToolResult>

export interface ProtocolDispatchOutcome {
  /** Null for JSON-RPC notifications (HTTP 202 Accepted, no stdio output). */
  response: JsonRpcResponse | null
  statusCode: number
}

export async function dispatchMcpJsonRpc(
  payload: unknown,
  executeTool: ToolCallExecutor,
): Promise<ProtocolDispatchOutcome> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      statusCode: 400,
      response: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request: expected JSON-RPC 2.0 object' },
      },
    }
  }

  const req = payload as Partial<JsonRpcRequest>
  const isNotification = req.id === undefined
  const id = req.id ?? null

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return {
      statusCode: 400,
      response: {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request: missing jsonrpc="2.0" or method' },
      },
    }
  }

  // Notifications never return a response body
  if (isNotification || req.method.startsWith('notifications/')) {
    return { statusCode: 202, response: null }
  }

  switch (req.method) {
    case 'initialize': {
      const requestedVersion =
        typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : ''
      const negotiated = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(
        requestedVersion,
      )
        ? requestedVersion
        : DEFAULT_PROTOCOL_VERSION

      return {
        statusCode: 200,
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: negotiated,
            capabilities: {
              tools: {},
            },
            serverInfo: MCP_SERVER_INFO,
            instructions: MCP_INSTRUCTIONS,
          },
        },
      }
    }

    case 'ping': {
      return {
        statusCode: 200,
        response: {
          jsonrpc: '2.0',
          id,
          result: {},
        },
      }
    }

    case 'tools/list': {
      return {
        statusCode: 200,
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            tools: MCP_TOOLS,
          },
        },
      }
    }

    case 'tools/call': {
      const params = req.params ?? {}
      const name = typeof params.name === 'string' ? params.name : ''
      const rawArgs = params.arguments
      if (!name) {
        return {
          statusCode: 200,
          response: {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Invalid params: missing tool name' },
          },
        }
      }
      if (!isKnownMcpTool(name)) {
        return {
          statusCode: 200,
          response: {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${name}` },
          },
        }
      }
      if (rawArgs !== undefined && (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))) {
        return {
          statusCode: 200,
          response: {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Invalid params: arguments must be an object' },
          },
        }
      }

      const args = (rawArgs as Record<string, unknown> | undefined) ?? {}
      try {
        const result = await executeTool(name, args)
        return {
          statusCode: 200,
          response: {
            jsonrpc: '2.0',
            id,
            result,
          },
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        return {
          statusCode: 200,
          response: {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: `Tool execution failed: ${message}` }],
              isError: true,
            } satisfies McpToolResult,
          },
        }
      }
    }

    default: {
      return {
        statusCode: 200,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${req.method}` },
        },
      }
    }
  }
}
