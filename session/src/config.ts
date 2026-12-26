import { Type, type Static } from "typebox";

/** The helper's settings. The chassis loader fills defaults, applies environment overrides and lists every error. */
export const Config = Type.Object({
  /** 8080 in the container, published as 127.0.0.1:4000:8080. chassis-core's health.js probes the same PORT. */
  port: Type.Integer({ minimum: 0, maximum: 65535, default: 8080 }),
  host: Type.String({ minLength: 1, default: "0.0.0.0" }),
  /** The helper's own origin as the browser sees it (ORIGIN): the Origin every fetch but GET must carry (AN-02). */
  origin: Type.String({ pattern: "^https?://[^/]+$", default: "http://localhost:4000" }),
  /**
   * Kong on the edge network (KONG_URL), where /api goes (R1.4). Its CA comes from NODE_EXTRA_CA_CERTS. HTTPS only:
   * the client secret goes to the token endpoint, and the callback trusts the ID token for coming over TLS (OP-460).
   */
  kongUrl: Type.String({ pattern: "^https://[^/]+$", default: "https://kong:8443" }),
  /**
   * The proxies in front of the helper, as addresses or CIDR ranges with commas between (TRUSTED_PROXIES). Only a
   * connection from one of them can name the browser's address in X-Forwarded-For. Empty: the browser connects itself.
   */
  trustedProxies: Type.String({ pattern: "^([0-9a-fA-F.:]+(/[0-9]+)?(,[0-9a-fA-F.:]+(/[0-9]+)?)*)?$", default: "" }),
  /**
   * Who people should ask for help (SUPPORT_CONTACT), shown as typed in error messages. It is in the app's page, which
   * anyone can open without signing in. Empty: no contact shows.
   */
  supportContact: Type.String({ default: "" }),
  logLevel: Type.Union(
    ["fatal", "error", "warn", "info", "debug", "trace"].map((l) => Type.Literal(l)),
    { default: "info" },
  ),
  /** The browser's Keycloak origin, through Kong's published port; also the origin of every token's `iss` (R1.4). */
  publicUrl: Type.String({ minLength: 1, default: "https://localhost:8443" }),
  /** The helper's confidential client in the test realm (OP-415). */
  clientId: Type.String({ minLength: 1, default: "setpiece-alpha-web" }),
  /** set-piece-project's deploy/tenants.yaml: maps the organisation claim's alias to its name (AF-04, OP-415). */
  tenantsFile: Type.String({ minLength: 1, default: "/config/tenants.yaml" }),
  /** A session unused this long lapses: Keycloak's SSO idle default, so neither side outlives the other by much. */
  sessionIdleSeconds: Type.Integer({ minimum: 1, default: 1800 }),
  /** A session older than this lapses however active: Keycloak's SSO maximum default (10 hours). */
  sessionMaxSeconds: Type.Integer({ minimum: 1, default: 36000 }),
});

export type Settings = Static<typeof Config>;

export const CONFIG_FILE = new URL("../config/config.yaml", import.meta.url).pathname;

/** The secret files the helper reads, each from /run/secrets/chassis/<name> (ADR 0013): the client secret (OP-415). */
export const SECRETS: readonly string[] = ["keycloak_alpha_web_secret"];
