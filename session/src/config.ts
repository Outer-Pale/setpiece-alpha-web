import { Type } from "typebox";

/** The helper's settings. The chassis loader fills defaults, applies environment overrides and lists every error. */
export const Config = Type.Object({
  /** 8080 in the container, published as 127.0.0.1:4000:8080. chassis-core's health.js probes the same PORT. */
  port: Type.Integer({ minimum: 0, maximum: 65535, default: 8080 }),
  host: Type.String({ minLength: 1, default: "0.0.0.0" }),
  logLevel: Type.Union(
    ["fatal", "error", "warn", "info", "debug", "trace"].map((l) => Type.Literal(l)),
    { default: "info" },
  ),
});

export const CONFIG_FILE = new URL("../config/config.yaml", import.meta.url).pathname;

/** The secret files the helper reads, each from /run/secrets/chassis/<name> (ADR 0013). Sign-in adds the client secret. */
export const SECRETS: readonly string[] = [];
