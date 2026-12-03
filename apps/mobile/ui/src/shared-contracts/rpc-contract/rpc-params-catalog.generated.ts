// GENERATED barrel (split into part1..part5 for <= 600 LOC compliance).
import type { z } from 'zod'
import { RPC_PARAMS_PART_1 } from './rpc-params-catalog.part1'
import { RPC_PARAMS_PART_2 } from './rpc-params-catalog.part2'
import { RPC_PARAMS_PART_3 } from './rpc-params-catalog.part3'
import { RPC_PARAMS_PART_4 } from './rpc-params-catalog.part4'
import { RPC_PARAMS_PART_5 } from './rpc-params-catalog.part5'

export const RPC_PARAMS_BY_METHOD = {
  ...RPC_PARAMS_PART_1,
  ...RPC_PARAMS_PART_2,
  ...RPC_PARAMS_PART_3,
  ...RPC_PARAMS_PART_4,
  ...RPC_PARAMS_PART_5,
} as const


// Why: these methods bind a schema the shared contract cannot hold because its value
// graph reaches into src/main. Listing them keeps the gap visible instead of absent.
export const RPC_METHODS_WITHOUT_SHARED_PARAMS: readonly string[] = [
  'emulator.install',
  'orchestration.send',
  'orchestration.taskUpdate',
  'reference.find',
  'reference.list'
]

export type RpcMethodName = keyof typeof RPC_PARAMS_BY_METHOD

// Why: z.output is the post-parse shape the handler receives, which is not what a
// client may send — a .default() field reads as required. z.input is not the answer
// either: requiredString is z.unknown().transform(...), so its input admits any value.
// Senders use RpcSendParams from ./rpc-send-params, which is derived from this map.
export type RpcParams<Method extends RpcMethodName> =
  (typeof RPC_PARAMS_BY_METHOD)[Method] extends z.ZodType
    ? z.output<(typeof RPC_PARAMS_BY_METHOD)[Method]>
    : void
