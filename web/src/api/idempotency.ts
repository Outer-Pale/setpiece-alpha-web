// One Idempotency-Key per user action, made when the action starts and reused
// by every retry of it (AF-21, A3). A UUID matches the chassis pattern
// ^[A-Za-z0-9_-]{16,128}$.
export const newIdempotencyKey = (): string => crypto.randomUUID();

export type Action<Input> = { input: Input; key: string };

export const startAction = <Input>(input: Input): Action<Input> => ({ input, key: newIdempotencyKey() });
