/**
 * 斜杠命令冲突降级注册器：与官方 dsh-pet（或其它占用同名斜杠命令的插件）共存时，
 * 宿主全局命令表会对重名命令抛 `already registered`；若不接住会拖垮整个宿主 apply。
 * 策略：先按主命令名注册；撞名时自动降级到带 `-dshwe` 后缀的别名；若仍失败则仅告警并返回空清理函数。
 * @module dsh-pet-dshwe/src/host/plugin/command-register
 */
import type { HostContext } from './context.ts';

/** 告警日志的最小形状。 */
export interface CommandWarnLogger {
  warn(message: string): void;
}

/** `ctx.commands.register` 的定义最小形状。 */
export interface SlashCommandDefinition {
  readonly name: string;
  readonly description: string;
  readonly input?: { readonly hint: string };
  readonly handler: (invocation: { rawInput: string }) => unknown;
}

/** 是否为宿主命令表抛出的「已注册」冲突错误。 */
function isAlreadyRegisteredError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /already registered/i.test(message);
}

/** 异常转单行描述。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 向注入 logger 或宿主 ctx.logger 打一行告警（绝不抛错）。 */
function warnConflict(ctx: HostContext, log: CommandWarnLogger | undefined, message: string): void {
  const target = log ?? (ctx?.logger as CommandWarnLogger | undefined);
  if (typeof target?.warn === 'function') target.warn(message);
}

/**
 * 尝试按主名注册斜杠命令；若撞名则自动降级到别名，确保共存场景下宿主插件可正常激活。
 *
 * @param ctx - 宿主上下文。
 * @param definition - 主命令定义（含主命令名）。
 * @param fallbackName - 主名被占用时的降级别名（如 `balance-dshwe`）。
 * @param log - 可选文件日志出口；省略时回落 `ctx.logger`。
 * @returns 用于 `ctx.effect` 收集的注销函数。
 */
export function registerCommandWithFallback(
  ctx: HostContext,
  definition: SlashCommandDefinition,
  fallbackName: string,
  log?: CommandWarnLogger,
): () => void {
  try {
    return ctx.commands.register(definition);
  } catch (error) {
    if (!isAlreadyRegisteredError(error)) {
      warnConflict(ctx, log, `[dsh-pet] 斜杠命令 /${definition.name} 注册失败（已跳过）：${describeError(error)}`);
      return () => {};
    }
    try {
      const dispose = ctx.commands.register({ ...definition, name: fallbackName });
      warnConflict(
        ctx,
        log,
        `[dsh-pet] 斜杠命令 /${definition.name} 已被其他插件注册（可能与官方 dsh-pet 共存），自动改用 /${fallbackName}`,
      );
      return dispose;
    } catch (fallbackError) {
      warnConflict(
        ctx,
        log,
        `[dsh-pet] 斜杠命令 /${definition.name} 与降级别名 /${fallbackName} 均注册失败（已跳过）：${describeError(fallbackError)}`,
      );
      return () => {};
    }
  }
}
