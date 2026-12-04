// A fake OpenID Connect provider for tests: discovery, authorize (approves at once), token (checks the code, the PKCE
// verifier and the client's secret), JWKS and userinfo. Only tests start it. It stands in for Google's issuer.
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

export type FakeUser = { sub: string; email: string; name: string; emailVerified?: boolean };

export type FakeOidc = {
  /** The issuer URL, e.g. http://127.0.0.1:41234 (no trailing slash). */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Who the next sign-in at the provider is. */
  nextUser: FakeUser;
  /** What the provider saw: every authorize and token request, for the tests to inspect. */
  seen: { authorize: URLSearchParams[]; token: URLSearchParams[] };
  close(): Promise<void>;
};

const b64 = (b: Buffer | string): string => Buffer.from(b).toString("base64url");

export async function startFakeOidc(options: { clientId?: string; clientSecret?: string; port?: number } = {}): Promise<FakeOidc> {
  const clientId = options.clientId ?? "fake-client-id";
  const clientSecret = options.clientSecret ?? "fake-client-secret";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = b64(randomBytes(6));
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" };
  const codes = new Map<string, { user: FakeUser; challenge: string | null; nonce: string | null; redirectUri: string }>();
  const tokens = new Map<string, FakeUser>();
  const state = { nextUser: { sub: "fake-sub-1", email: "ada@example.test", name: "Ada Fake", emailVerified: true } as FakeUser };
  const seen: FakeOidc["seen"] = { authorize: [], token: [] };
  let issuer = "";

  const readBody = async (req: IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  };
  const idToken = (user: FakeUser, nonce: string | null): string => {
    const now = Math.floor(Date.now() / 1000);
    const header = b64(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
    const claims = b64(
      JSON.stringify({ iss: issuer, aud: clientId, sub: user.sub, email: user.email, email_verified: user.emailVerified ?? true, name: user.name, iat: now, exp: now + 3600, ...(nonce ? { nonce } : {}) }),
    );
    const sig = sign("RSA-SHA256", Buffer.from(`${header}.${claims}`), privateKey);
    return `${header}.${claims}.${b64(sig)}`;
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", issuer);
      const json = (status: number, body: unknown): void => {
        res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
        });
      }
      if (url.pathname === "/jwks") return json(200, { keys: [jwk] });
      if (url.pathname === "/authorize") {
        seen.authorize.push(url.searchParams);
        const redirect = url.searchParams.get("redirect_uri");
        if (url.searchParams.get("client_id") !== clientId || redirect === null) return json(400, { error: "invalid_client" });
        const code = b64(randomBytes(16));
        codes.set(code, { user: state.nextUser, challenge: url.searchParams.get("code_challenge"), nonce: url.searchParams.get("nonce"), redirectUri: redirect });
        const back = new URL(redirect);
        back.searchParams.set("code", code);
        const s = url.searchParams.get("state");
        if (s !== null) back.searchParams.set("state", s);
        res.writeHead(302, { location: back.toString() });
        return void res.end();
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const form = new URLSearchParams(await readBody(req));
        seen.token.push(form);
        let id = form.get("client_id");
        let secret = form.get("client_secret");
        const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? "");
        if (basic) [id, secret] = Buffer.from(basic[1]!, "base64").toString("utf8").split(":").map(decodeURIComponent) as [string, string];
        if (id !== clientId || secret !== clientSecret) return json(401, { error: "invalid_client" });
        const entry = codes.get(form.get("code") ?? "");
        if (!entry || form.get("grant_type") !== "authorization_code") return json(400, { error: "invalid_grant" });
        codes.delete(form.get("code")!);
        if (entry.redirectUri !== form.get("redirect_uri")) return json(400, { error: "invalid_grant", error_description: "redirect_uri differs" });
        if (entry.challenge !== null) {
          const verifier = form.get("code_verifier") ?? "";
          if (b64(createHash("sha256").update(verifier).digest()) !== entry.challenge) return json(400, { error: "invalid_grant", error_description: "PKCE verifier does not match" });
        }
        const access = b64(randomBytes(16));
        tokens.set(access, entry.user);
        return json(200, { access_token: access, token_type: "Bearer", expires_in: 3600, scope: "openid email profile", id_token: idToken(entry.user, entry.nonce) });
      }
      if (url.pathname === "/userinfo") {
        const user = tokens.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
        if (!user) return json(401, { error: "invalid_token" });
        return json(200, { sub: user.sub, email: user.email, email_verified: user.emailVerified ?? true, name: user.name });
      }
      json(404, { error: "not_found" });
    })().catch((e: unknown) => {
      res.writeHead(500);
      res.end(String(e));
    });
  });
  await new Promise<void>((ok) => server.listen(options.port ?? 0, "127.0.0.1", ok));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the fake OIDC server has no port");
  issuer = `http://127.0.0.1:${address.port}`;
  return {
    issuer,
    clientId,
    clientSecret,
    get nextUser() {
      return state.nextUser;
    },
    set nextUser(u: FakeUser) {
      state.nextUser = u;
    },
    seen,
    close: () => new Promise<void>((ok) => (server.closeAllConnections(), server.close(() => ok()))),
  };
}
