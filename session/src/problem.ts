import { STATUS_CODES } from "node:http";
import type { FastifyReply } from "fastify";

/** Answers a Problem in the shape the helper's error handler uses, plus any extra members (detail, retryable). */
export function sendProblem(
  reply: FastifyReply,
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
): FastifyReply {
  return reply
    .code(status)
    .type("application/problem+json")
    .send({ type: "about:blank", title: STATUS_CODES[status] ?? "Error", status, code, ...extra });
}
