import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { acceptOnLogin } from "./account-arrival";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import {
  organizerAccountLoginRequestSchema,
  organizerAccountLoginResponseSchema,
  organizerAccountRegistrationRequestSchema,
  type OrganizerAccountLoginRequest,
  type OrganizerAccountLoginResponse,
  SHA256_HEX_PATTERN,
  SHORT_SESSION_LIFETIME_MS
} from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { schema } from "@o-tid/database";
import type { DbExecutor } from "./snapshot";
import { consumeAccountRequestAllowance, DEFAULT_REGISTRATIONS_PER_HOUR, purgeStaleThrottles, throttleHmac } from "./account-throttle";
import { UUID_PATTERN, sha256Hex as sha256 } from "./serialization";
import { verificationForUnverifiedLogin, type EmailVerificationDelivery } from "./email-verification";

const TOKEN_PREFIX = "otid_user_session_v1";
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DUMMY_ID = "00000000-0000-4000-8000-000000000000";
const DUMMY_SALT = Buffer.alloc(16);
const DUMMY_HASH = Buffer.alloc(32);
// ADR-0168: en inloggning ska räcka en hel tävlingshelg ("Kom ihåg mig på den här datorn").
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
/** ADR-0205 tillägg: den korta sessionen (tolv timmar), samma värde som kakans gräns i webben. */
export { SHORT_SESSION_LIFETIME_MS };
/**
 * Inloggningsspärren: 5 fel för en e-postadress inom 15 minuter spärrar adressen i 15 minuter (tidsbegränsat, aldrig för
 * alltid). Steg 46: dessutom spärras en klientadress (IP) i 15 minuter efter 30 fel inom 15 minuter, oavsett e-postadress,
 * så att en angripare inte kan prova många konton. En lyckad inloggning nollställer bara e-postadressens räknare. ADR-0205:
 * ett nytt lösenord (återställning eller bekräftelse) efter att felen började räknas häver spärren för adressen.
 */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILED_ATTEMPTS = 5;
export const MAX_FAILED_ATTEMPTS_PER_CLIENT = 30;
const SCRYPT_OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 } as const;

type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
interface ParsedToken { id: string; secret: Buffer }

export interface UserAccountPrincipal {
  accountId: string;
  sessionId: string;
  email: string;
  displayName: string;
  superadmin: boolean;
  expiresAt: string;
  /** ADR-0186: adressen är bekräftad; behörigheter som andra ger kontot gäller först då. */
  emailVerified: boolean;
  /** Demoläget del 2: satt för ett gästkonto (när det tas bort). Bara anropare med `allowGuest` får ett sådant. */
  guestExpiresAt?: string;
}

export interface UserAccountSessionProof {
  sessionToken: string | null;
  csrfCookie?: string | null;
  csrfHeader?: string | null;
  requireCsrf?: boolean;
  /**
   * Demoläget del 2: ett gästkonto släpps bara in där anroparen uttryckligen tillåter det (den egna tävlingens rollkontroll,
   * frågan "vem är inloggad?", förhandsvisningen och utloggningen). Överallt annars är svaret "unauthorized", så att en ny
   * kontosida aldrig öppnas för gäster av misstag.
   */
  allowGuest?: boolean;
}

export type UserAccountAuthenticationResult =
  | { status: "unauthorized" | "forbidden" }
  | { status: "authenticated"; principal: UserAccountPrincipal };

export type UserAccountLoginResult =
  | { status: "rate-limited" | "blocked" }
  /** ADR-0186: rätt lösenord men obekräftad adress (med e-post inställd): samma svar, och `verification` att skicka. */
  | { status: "unauthorized"; verification?: EmailVerificationDelivery }
  | { status: "authenticated"; response: OrganizerAccountLoginResponse; sessionToken: string; csrfToken: string };

export interface UserAccountRuntimeOptions {
  now?: Date;
  accountId?: string;
  saltBytes?: Uint8Array;
  sessionId?: string;
  sessionSecretBytes?: Uint8Array;
  csrfSecretBytes?: Uint8Array;
  /** Klientens adress (inloggningens spärr per IP, steg 46); sparas bara som HMAC. */
  clientKey?: string;
  /** ADR-0186: med e-post inställd loggas ett obekräftat konto inte in; det får en ny bekräftelselänk i stället. */
  requireVerifiedEmail?: boolean;
  /** ADR-0205 tillägg: false = kort session (tolv timmar) för en lånad dator; förval lång (30 dygn). */
  remember?: boolean;
}

function validDate(value: Date): Date {
  if (!Number.isFinite(value.getTime())) throw new Error("Ogiltig tidpunkt");
  return value;
}

function validUuid(value: string): string {
  if (!UUID_PATTERN.test(value)) throw new Error("Ogiltigt id");
  return value;
}

function bytes(value: Uint8Array | undefined, length: number): Buffer {
  const result = value === undefined ? randomBytes(length) : Buffer.from(value);
  if (result.length !== length) throw new Error("Ogiltig hemlighetslängd");
  return result;
}


/** Lösenordets verifierare (scrypt). */
export async function scryptVerifier(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT_OPTIONS, (error, derived) => {
      if (error) reject(error);
      else resolve(Buffer.from(derived));
    });
  });
}

function token(id: string, secret: Buffer): string {
  return `${TOKEN_PREFIX}.${id}.${secret.toString("base64url")}`;
}

function parseToken(value: string | null): ParsedToken | undefined {
  if (value === null || value.length > 128) return undefined;
  const match = /^otid_user_session_v1\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match?.[1] || !match[2] || !UUID_PATTERN.test(match[1]) || !SECRET_PATTERN.test(match[2])) return undefined;
  const decoded = Buffer.from(match[2], "base64url");
  if (decoded.length !== 32 || decoded.toString("base64url") !== match[2]) return undefined;
  return { id: match[1], secret: decoded };
}

function hashMatches(secret: Buffer, storedHash: string | undefined): boolean {
  const actual = Buffer.from(sha256(secret), "hex");
  const expected = storedHash && SHA256_HEX_PATTERN.test(storedHash) ? Buffer.from(storedHash, "hex") : DUMMY_HASH;
  return timingSafeEqual(actual, expected);
}

function csrfMatches(cookie: string | null | undefined, header: string | null | undefined, storedHash: string): boolean {
  const cookieBytes = cookie && SECRET_PATTERN.test(cookie) ? Buffer.from(cookie, "base64url") : Buffer.alloc(32);
  const headerBytes = header && SECRET_PATTERN.test(header) ? Buffer.from(header, "base64url") : Buffer.alloc(32);
  const expected = SHA256_HEX_PATTERN.test(storedHash) ? Buffer.from(storedHash, "hex") : DUMMY_HASH;
  return timingSafeEqual(Buffer.from(sha256(cookieBytes), "hex"), expected) &&
    timingSafeEqual(Buffer.from(sha256(headerBytes), "hex"), expected) &&
    timingSafeEqual(cookieBytes, headerBytes);
}

type AccountRow = typeof schema.userAccounts.$inferSelect;

/** Lägger till en ny verifierarversion. Sessioner med äldre version slutar gälla (lösenordsbyte loggar ut). */
export async function appendUserAccountPasswordVerifier(
  tx: DbExecutor,
  input: { accountId: string; password: string; previousVersion: number },
  now: Date,
  saltBytes?: Uint8Array
): Promise<number> {
  if (input.previousVersion >= 2_147_483_647) throw new Error("Verifierarversionen är full");
  const salt = bytes(saltBytes, 16);
  const verifier = await scryptVerifier(input.password, salt);
  const version = input.previousVersion + 1;
  await tx.insert(schema.userAccountPasswordVerifiers).values({
    accountId: input.accountId, version, algorithm: "scrypt-v1", saltHex: salt.toString("hex"),
    verifierHex: verifier.toString("hex"), createdAt: now
  });
  return version;
}

export async function currentUserAccountVerifier(tx: DbExecutor, accountId: string) {
  const [verifier] = await tx.select().from(schema.userAccountPasswordVerifiers)
    .where(eq(schema.userAccountPasswordVerifiers.accountId, accountId))
    .orderBy(desc(schema.userAccountPasswordVerifiers.version)).limit(1);
  return verifier;
}

/** Jämför lösenordet med kontots senaste verifierare i konstant tid (även när kontot saknas). */
export async function userAccountPasswordMatches(
  verifier: { saltHex: string; verifierHex: string } | undefined,
  password: string
): Promise<boolean> {
  const derived = await scryptVerifier(password, verifier?.saltHex ? Buffer.from(verifier.saltHex, "hex") : DUMMY_SALT);
  const expected = verifier?.verifierHex && SHA256_HEX_PATTERN.test(verifier.verifierHex)
    ? Buffer.from(verifier.verifierHex, "hex") : DUMMY_HASH;
  return timingSafeEqual(derived, expected) && !!verifier;
}

/** Ny session för kontot på den här enheten. */
export async function issueUserAccountSession(
  tx: DbExecutor,
  account: AccountRow,
  passwordVersion: number,
  now: Date,
  options: UserAccountRuntimeOptions = {}
): Promise<Extract<UserAccountLoginResult, { status: "authenticated" }>> {
  const sessionId = validUuid(options.sessionId ?? randomUUID());
  const sessionSecret = bytes(options.sessionSecretBytes, 32);
  const csrfSecret = bytes(options.csrfSecretBytes, 32);
  const expiresAt = new Date(now.getTime() + (options.remember === false ? SHORT_SESSION_LIFETIME_MS : SESSION_LIFETIME_MS));
  await tx.insert(schema.userAccountSessions).values({
    id: sessionId, accountId: account.id, passwordVersion,
    sessionSecretHash: sha256(sessionSecret), csrfSecretHash: sha256(csrfSecret), issuedAt: now, expiresAt
  });
  return {
    status: "authenticated",
    response: organizerAccountLoginResponseSchema.parse({
      formatVersion: 1, accountId: account.id, email: account.email, displayName: account.displayName,
      superadmin: account.isSuperadmin, expiresAt: expiresAt.toISOString(), emailVerified: account.emailVerifiedAt !== null
    }),
    sessionToken: token(sessionId, sessionSecret),
    csrfToken: csrfSecret.toString("base64url")
  };
}

/** Spärrar alla kontots giltiga sessioner (spärr av kontot, borttagning, återställning). */
export async function revokeAllUserAccountSessions(tx: DbExecutor, accountId: string, now: Date, reason: string): Promise<number> {
  const sessions = await tx.select({ id: schema.userAccountSessions.id }).from(schema.userAccountSessions)
    .leftJoin(schema.userAccountSessionRevocations,
      eq(schema.userAccountSessionRevocations.sessionId, schema.userAccountSessions.id))
    .where(and(eq(schema.userAccountSessions.accountId, accountId), gt(schema.userAccountSessions.expiresAt, now),
      isNull(schema.userAccountSessionRevocations.id)));
  for (const session of sessions) {
    await tx.insert(schema.userAccountSessionRevocations).values({ sessionId: session.id, revokedAt: now, reason });
  }
  return sessions.length;
}

/**
 * Granskningen 3.4: återkallar kontots AI-kopplingar (30 dagars förnyelsenycklar till /api/mcp) och koder som inte lösts in.
 * Anropas när lösenordet återställs eller byts och vid "Logga ut från alla enheter"; annars behåller den som tagit över kontot
 * sin åtkomst. (Inte vid Google-koppling eller bekräftad adress, där kontots ägare är densamma.)
 */
export async function revokeAllUserAccountOauthGrants(tx: DbExecutor, accountId: string, now: Date): Promise<void> {
  await tx.update(schema.oauthGrants).set({ revokedAt: now })
    .where(and(eq(schema.oauthGrants.accountId, accountId), isNull(schema.oauthGrants.revokedAt)));
  await tx.update(schema.oauthCodes).set({ usedAt: now })
    .where(and(eq(schema.oauthCodes.accountId, accountId), isNull(schema.oauthCodes.usedAt)));
}

export type UserAccountRegistrationResult =
  | { status: "invalid-request" | "conflict" | "rate-limited" }
  | Extract<UserAccountLoginResult, { status: "authenticated" }>;

export interface UserAccountRegistrationOptions extends UserAccountRuntimeOptions {
  /** Klientens adress (IP). Med adress räknas försöket mot `registrationsPerHour`. */
  clientKey?: string;
  registrationsPerHour?: number;
}

/**
 * Öppen registrering (ADR-0172 beslut 1). Skapar kontot och loggar in. Upptagen adress ger `conflict`,
 * för många försök från samma adress inom en timme ger `rate-limited`.
 */
export async function registerUserAccount(
  db: Database,
  request: unknown,
  options: UserAccountRegistrationOptions = {}
): Promise<UserAccountRegistrationResult> {
  const now = validDate(options.now ?? new Date());
  if (options.clientKey !== undefined) {
    const allowed = await db.transaction((tx) => consumeAccountRequestAllowance(tx, {
      scope: "REGISTER_IP", key: options.clientKey!, limit: options.registrationsPerHour ?? DEFAULT_REGISTRATIONS_PER_HOUR
    }, now));
    if (!allowed) return { status: "rate-limited" };
  }
  const parsed = organizerAccountRegistrationRequestSchema.safeParse(request);
  if (!parsed.success) return { status: "invalid-request" };
  const accountId = validUuid(options.accountId ?? randomUUID());
  const salt = bytes(options.saltBytes, 16);
  const verifier = await scryptVerifier(parsed.data.password, salt);
  return db.transaction(async (tx) => {
    const inserted = await tx.insert(schema.userAccounts)
      .values({ id: accountId, email: parsed.data.email, displayName: parsed.data.displayName, createdAt: now, lastLoginAt: now })
      .onConflictDoNothing().returning();
    const account = inserted[0];
    if (!account) return { status: "conflict" } as const;
    await tx.insert(schema.userAccountPasswordVerifiers).values({
      accountId, version: 1, algorithm: "scrypt-v1", saltHex: salt.toString("hex"),
      verifierHex: verifier.toString("hex"), createdAt: now
    });
    return issueUserAccountSession(tx, account, 1, now, options);
  });
}

export async function loginUserAccount(
  db: Database,
  request: OrganizerAccountLoginRequest,
  options: UserAccountRuntimeOptions = {}
): Promise<UserAccountLoginResult> {
  const parsed = organizerAccountLoginRequestSchema.safeParse(request);
  if (!parsed.success) return { status: "unauthorized" };
  const now = validDate(options.now ?? new Date());
  // ADR-0189 beslut 7: spärren gäller adressen från den här IP-adressen, så att ingen annan kan låsa ute kontot.
  const loginKeyHash = loginThrottleKey(parsed.data.email, options.clientKey);
  const clientKeyHash = options.clientKey ? throttleHmac(`login-client\u0000${options.clientKey}`) : undefined;
  return db.transaction(async (tx) => {
    await purgeStaleThrottles(tx, now);
    const lockThrottle = async (keyHash: string) => {
      await tx.insert(schema.userAccountLoginThrottles).values({ loginKeyHash: keyHash, windowStartedAt: now, failedAttempts: 0 })
        .onConflictDoNothing();
      const [row] = await tx.select().from(schema.userAccountLoginThrottles)
        .where(eq(schema.userAccountLoginThrottles.loginKeyHash, keyHash)).for("update");
      if (!row) throw new Error("Inloggningsspärr saknas");
      return row;
    };
    const blocked = (row: { blockedUntil: Date | null }) => !!row.blockedUntil && row.blockedUntil.getTime() > now.getTime();
    // Klientens rad låses före e-postadressens, alltid i samma ordning.
    const client = clientKeyHash ? await lockThrottle(clientKeyHash) : undefined;
    let throttle = await lockThrottle(loginKeyHash);
    if ((client && blocked(client)) || blocked(throttle)) {
      // ADR-0205 beslut 3: ett lösenord som byttes (återställning, bekräftelse) efter att felen började räknas häver spärren
      // för adressen, också spärren per IP-adress för det här försöket. Den som har bytt lösenord via e-posten gissar inte.
      const changed = await passwordChangedSince(tx, parsed.data.email,
        [client && blocked(client) ? client.windowStartedAt : undefined, blocked(throttle) ? throttle.windowStartedAt : undefined]);
      if (!changed) return { status: "rate-limited" } as const;
      if (blocked(throttle)) {
        [throttle] = await tx.update(schema.userAccountLoginThrottles).set({ windowStartedAt: now, failedAttempts: 0, blockedUntil: null })
          .where(eq(schema.userAccountLoginThrottles.loginKeyHash, loginKeyHash)).returning() as [typeof throttle];
      }
    }
    const countFailure = async (row: typeof throttle, limit: number) => {
      const inWindow = now.getTime() - row.windowStartedAt.getTime() < LOGIN_WINDOW_MS;
      const failedAttempts = inWindow ? row.failedAttempts + 1 : 1;
      await tx.update(schema.userAccountLoginThrottles).set({
        windowStartedAt: inWindow ? row.windowStartedAt : now,
        failedAttempts,
        blockedUntil: failedAttempts >= limit ? new Date(now.getTime() + LOGIN_WINDOW_MS) : null
      }).where(eq(schema.userAccountLoginThrottles.loginKeyHash, row.loginKeyHash));
    };
    const [account] = await tx.select().from(schema.userAccounts)
      .where(eq(schema.userAccounts.email, parsed.data.email)).for("update");
    const verifier = account ? await currentUserAccountVerifier(tx, account.id) : undefined;
    const passwordMatches = await userAccountPasswordMatches(verifier, parsed.data.password);
    if (!account || !verifier || !passwordMatches) {
      await countFailure(throttle, MAX_FAILED_ATTEMPTS);
      if (client && !blocked(client)) await countFailure(client, MAX_FAILED_ATTEMPTS_PER_CLIENT);
      return { status: "unauthorized" } as const;
    }
    await clearUserAccountLoginThrottle(tx, account.email, now, options.clientKey);
    // Ett spärrat konto får veta det först när lösenordet stämmer.
    if (account.blockedAt) return { status: "blocked" } as const;
    // ADR-0186: samma svar som fel lösenord, så att registreringen inte avslöjar om adressen fanns; länken kommer med e-post.
    if (options.requireVerifiedEmail && !account.emailVerifiedAt) {
      const verification = await verificationForUnverifiedLogin(tx, account, now);
      return verification ? { status: "unauthorized", verification } as const : { status: "unauthorized" } as const;
    }
    await tx.update(schema.userAccounts).set({ lastLoginAt: now }).where(eq(schema.userAccounts.id, account.id));
    // ADR-0188 beslut 6: behörigheter sparade för adressen gäller när personen loggar in med den.
    await acceptOnLogin(tx, account.id, now);
    return issueUserAccountSession(tx, account, verifier.version, now,
      parsed.data.remember === undefined ? options : { ...options, remember: parsed.data.remember });
  });
}

/**
 * ADR-0205 tillägg: är sessionen en lång ("Kom ihåg mig")? En ny session för samma enhet får samma slag. Tillägget 2026-12-01:
 * en kort session kan ha förlängts av avläsningen, men aldrig längre än `SHORT_SESSION_MAX_LIFETIME_MS` från inloggningen.
 */
export async function sessionRemembered(tx: DbExecutor, sessionId: string): Promise<boolean> {
  const [session] = await tx.select({ issuedAt: schema.userAccountSessions.issuedAt, expiresAt: schema.userAccountSessions.expiresAt })
    .from(schema.userAccountSessions).where(eq(schema.userAccountSessions.id, sessionId));
  return !session || session.expiresAt.getTime() - session.issuedAt.getTime() > SHORT_SESSION_MAX_LIFETIME_MS;
}

/** ADR-0205 tillägg 2026-12-01: avläsningen förnyar en kort session som har mindre än så här kvar. */
export const READOUT_SESSION_EXTEND_BELOW_MS = 6 * 60 * 60 * 1000;
/** ADR-0205 tillägg 2026-12-01: en kort session förnyas aldrig längre än tre dygn från inloggningen (lånade datorer). */
export const SHORT_SESSION_MAX_LIFETIME_MS = 3 * 24 * 60 * 60 * 1000;

export interface RenewedUserAccountSession {
  sessionToken: string;
  csrfToken: string;
  expiresAt: string;
}

/**
 * ADR-0205 tillägg 2026-12-01: en avläsningsstation som används (paketet hämtas, avläsningar skickas) ska inte loggas ut mitt i
 * tävlingen. En kort session (utan "Kom ihåg mig") som gäller men har mindre än sex timmar kvar får en efterträdare som gäller
 * till nu plus tolv timmar, dock högst tre dygn efter inloggningen. Sessionsraderna får inte ändras (databasen vägrar), därför
 * en ny rad med samma konto, lösenordsversion och inloggningstid (`issued_at`), så att "nyss inloggad" och slaget (kort) består.
 * Den gamla sessionen spärras inte: en samtidig begäran med den gamla kakan går igenom, och den går ut inom sex timmar.
 * Långa sessioner, sessioner som gått ut och sessioner som redan har en efterträdare rörs inte. Ger den nya sessionen, som
 * anroparen sätter som sessionskaka (ingen `Expires`, eftersom den gäller högst tolv timmar), eller undefined.
 */
export async function renewShortSessionForReadout(
  db: Database,
  sessionId: string,
  now = new Date(),
  options: Pick<UserAccountRuntimeOptions, "sessionId" | "sessionSecretBytes" | "csrfSecretBytes"> = {}
): Promise<RenewedUserAccountSession | undefined> {
  const at = validDate(now);
  if (!UUID_PATTERN.test(sessionId)) return undefined;
  const sessions = schema.userAccountSessions;
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).for("update");
    if (!old) return undefined;
    const left = old.expiresAt.getTime() - at.getTime();
    const lifetime = old.expiresAt.getTime() - old.issuedAt.getTime();
    if (left <= 0 || left >= READOUT_SESSION_EXTEND_BELOW_MS || lifetime > SHORT_SESSION_MAX_LIFETIME_MS) return undefined;
    const expiresAt = new Date(Math.min(at.getTime() + SHORT_SESSION_LIFETIME_MS, old.issuedAt.getTime() + SHORT_SESSION_MAX_LIFETIME_MS));
    if (expiresAt.getTime() <= old.expiresAt.getTime()) return undefined;
    // En spärrad session (utloggning) får ingen efterträdare. Konto och lösenordsversion prövas vid varje begäran som förut.
    const [revoked] = await tx.select({ id: schema.userAccountSessionRevocations.id }).from(schema.userAccountSessionRevocations)
      .where(eq(schema.userAccountSessionRevocations.sessionId, old.id)).limit(1);
    if (revoked) return undefined;
    // En samtidig begäran har redan förnyat sessionen (samma konto och inloggningstid, senare slut): ingen andra efterträdare.
    const [successor] = await tx.select({ id: sessions.id }).from(sessions)
      .where(and(eq(sessions.accountId, old.accountId), eq(sessions.issuedAt, old.issuedAt), gt(sessions.expiresAt, old.expiresAt)))
      .limit(1);
    if (successor) return undefined;
    const id = validUuid(options.sessionId ?? randomUUID());
    const sessionSecret = bytes(options.sessionSecretBytes, 32);
    const csrfSecret = bytes(options.csrfSecretBytes, 32);
    await tx.insert(sessions).values({
      id, accountId: old.accountId, passwordVersion: old.passwordVersion,
      sessionSecretHash: sha256(sessionSecret), csrfSecretHash: sha256(csrfSecret), issuedAt: old.issuedAt, expiresAt
    });
    return { sessionToken: token(id, sessionSecret), csrfToken: csrfSecret.toString("base64url"), expiresAt: expiresAt.toISOString() };
  });
}

/** När sessionen gavs (för en ny inloggning nyss, ADR-0205 tillägg), eller undefined. */
export async function sessionIssuedAt(tx: DbExecutor, sessionId: string): Promise<Date | undefined> {
  const [session] = await tx.select({ issuedAt: schema.userAccountSessions.issuedAt })
    .from(schema.userAccountSessions).where(eq(schema.userAccountSessions.id, sessionId));
  return session?.issuedAt;
}

/**
 * ADR-0205 tillägg: "Logga ut från alla enheter" under Mitt konto. Alla kontots sessioner spärras, också den här; kakorna
 * tas bort av anroparen. Returnerar hur många sessioner som spärrades.
 */
export async function logoutAllUserAccountSessions(
  db: Database, proof: UserAccountSessionProof, now = new Date()
): Promise<{ status: "unauthorized" | "forbidden" } | { status: "logged-out"; sessions: number }> {
  const at = validDate(now);
  return db.transaction(async (tx) => {
    const auth = await authenticateUserAccountSessionForMutation(tx, { ...proof, requireCsrf: true }, at);
    if (auth.status !== "authenticated") return auth;
    await revokeAllUserAccountOauthGrants(tx, auth.principal.accountId, at);
    return { status: "logged-out", sessions: await revokeAllUserAccountSessions(tx, auth.principal.accountId, at, "USER_LOGOUT_ALL") } as const;
  });
}

/**
 * ADR-0205 beslut 3: har kontot med adressen fått ett nytt lösenord efter var och en av tidpunkterna (de spärrar som är satta)?
 * Ett konto som saknas har aldrig bytt lösenord.
 */
async function passwordChangedSince(tx: DbExecutor, email: string, since: readonly (Date | undefined)[]): Promise<boolean> {
  const [account] = await tx.select({ id: schema.userAccounts.id }).from(schema.userAccounts).where(eq(schema.userAccounts.email, email));
  const verifier = account ? await currentUserAccountVerifier(tx, account.id) : undefined;
  if (!verifier) return false;
  return since.every(time => !time || verifier.createdAt.getTime() > time.getTime());
}

/**
 * Nyckeln för inloggningsspärren: adressen tillsammans med klientens IP-adress (ADR-0189 beslut 7), eller bara adressen när
 * IP-adressen saknas (tester och kommandon). Fem fel spärrar alltså bara den IP-adressen för adressen; samma IP-adress spärras
 * dessutom efter 30 fel oavsett adress.
 */
function loginThrottleKey(email: string, clientKey?: string): string {
  return clientKey ? throttleHmac(`login\u0000${email}\u0000${clientKey}`) : throttleHmac(`login\u0000${email}`);
}

/** Nollställer inloggningsspärren för adressen (lyckad inloggning eller nytt lösenord). */
export async function clearUserAccountLoginThrottle(tx: DbExecutor, email: string, now: Date, clientKey?: string): Promise<void> {
  const keys = [loginThrottleKey(email), ...(clientKey ? [loginThrottleKey(email, clientKey)] : [])];
  await tx.update(schema.userAccountLoginThrottles).set({ windowStartedAt: now, failedAttempts: 0, blockedUntil: null })
    .where(inArray(schema.userAccountLoginThrottles.loginKeyHash, keys));
}

/** Kontots session (och CSRF-paret för en skrivning). Används också av tävlingens rollkontroll (`race-session.ts`). */
export async function authorizeUserAccountSession(
  tx: DbExecutor,
  proof: UserAccountSessionProof,
  now: Date,
  lock: "none" | "share" | "update"
): Promise<UserAccountAuthenticationResult> {
  const parsed = parseToken(proof.sessionToken);
  const sessionQuery = tx.select().from(schema.userAccountSessions)
    .where(eq(schema.userAccountSessions.id, parsed?.id ?? DUMMY_ID));
  const [session] = lock === "share" ? await sessionQuery.for("share") :
    lock === "update" ? await sessionQuery.for("update") : await sessionQuery;
  if (!session || !parsed || !hashMatches(parsed.secret, session.sessionSecretHash)) return { status: "unauthorized" };
  const accountQuery = tx.select().from(schema.userAccounts).where(eq(schema.userAccounts.id, session.accountId));
  const [account] = lock === "share" ? await accountQuery.for("share") :
    lock === "update" ? await accountQuery.for("update") : await accountQuery;
  if (lock !== "none") {
    const guardQuery = tx.select({ accountId: schema.userAccountAuthGuards.accountId })
      .from(schema.userAccountAuthGuards).where(eq(schema.userAccountAuthGuards.accountId, session.accountId));
    const [guard] = lock === "share" ? await guardQuery.for("share") : await guardQuery.for("update");
    if (!guard) return { status: "unauthorized" };
  }
  const [currentVerifier] = await tx.select({ version: schema.userAccountPasswordVerifiers.version })
    .from(schema.userAccountPasswordVerifiers)
    .where(eq(schema.userAccountPasswordVerifiers.accountId, session.accountId))
    .orderBy(desc(schema.userAccountPasswordVerifiers.version)).limit(1);
  const [sessionRevocation] = await tx.select({ id: schema.userAccountSessionRevocations.id })
    .from(schema.userAccountSessionRevocations).where(eq(schema.userAccountSessionRevocations.sessionId, session.id)).limit(1);
  if (!account || !currentVerifier || account.blockedAt || sessionRevocation ||
    session.passwordVersion !== currentVerifier.version ||
    session.issuedAt.getTime() > now.getTime() || session.expiresAt.getTime() <= now.getTime()) {
    return { status: "unauthorized" };
  }
  if (account.guestExpiresAt && (!proof.allowGuest || account.guestExpiresAt.getTime() <= now.getTime())) return { status: "unauthorized" };
  if (proof.requireCsrf && !csrfMatches(proof.csrfCookie, proof.csrfHeader, session.csrfSecretHash)) {
    return { status: "forbidden" };
  }
  return { status: "authenticated", principal: {
    accountId: account.id, sessionId: session.id, email: account.email, displayName: account.displayName,
    superadmin: account.isSuperadmin, expiresAt: session.expiresAt.toISOString(), emailVerified: account.emailVerifiedAt !== null,
    ...(account.guestExpiresAt ? { guestExpiresAt: account.guestExpiresAt.toISOString() } : {})
  } };
}

export async function authenticateUserAccountSession(
  db: Database,
  proof: UserAccountSessionProof,
  now = new Date()
): Promise<UserAccountAuthenticationResult> {
  return db.transaction((tx) => authorizeUserAccountSession(tx, proof, validDate(now), "share"));
}

/**
 * Prövar sessionen och CSRF-paret mot databasen innan en stor kropp (kartfil, säkerhetskopia) läses: en ogiltig kaka eller
 * en gissad CSRF-rubrik ska ge 401/403 utan att något skrivits till databasen eller disken. Spärrar ingenting (läser bara).
 */
export async function authenticateAccountSessionForWrite(
  db: Database,
  proof: UserAccountSessionProof,
  now = new Date()
): Promise<UserAccountAuthenticationResult> {
  return authenticateUserAccountSession(db, { ...proof, requireCsrf: true }, now);
}

export async function authenticateUserAccountSessionForMutation(
  tx: DatabaseTransaction,
  proof: UserAccountSessionProof,
  now = new Date()
): Promise<UserAccountAuthenticationResult> {
  return authorizeUserAccountSession(tx, proof, validDate(now), "update");
}

export async function authenticateUserAccountSessionForProtectedRead(
  tx: DatabaseTransaction,
  proof: UserAccountSessionProof,
  now = new Date()
): Promise<UserAccountAuthenticationResult> {
  return authorizeUserAccountSession(tx, proof, validDate(now), "share");
}

/**
 * Spärrar sessionen. CSRF-nyckeln krävs om inte anroparen uttryckligen säger `requireCsrf: false`: utloggningens route kräver
 * i stället exakt Origin (städrundan 2026-11-07), så att sessionen alltid kan spärras även när CSRF-kakan saknas. Att logga ut
 * någon är ofarligt, och en annan webbplats kan inte skicka exakt Origin.
 */
export async function logoutUserAccountSession(
  db: Database,
  proof: UserAccountSessionProof,
  now = new Date()
): Promise<{ status: "unauthorized" | "forbidden" | "logged-out" | "already-logged-out" }> {
  const loggedOutAt = validDate(now);
  return db.transaction(async (tx) => {
    const auth = await authenticateUserAccountSessionForMutation(tx, { ...proof, allowGuest: true, requireCsrf: proof.requireCsrf !== false }, loggedOutAt);
    if (auth.status !== "authenticated") return auth;
    const [existing] = await tx.select({ id: schema.userAccountSessionRevocations.id })
      .from(schema.userAccountSessionRevocations)
      .where(eq(schema.userAccountSessionRevocations.sessionId, auth.principal.sessionId));
    if (existing) return { status: "already-logged-out" } as const;
    await tx.insert(schema.userAccountSessionRevocations).values({
      sessionId: auth.principal.sessionId, revokedAt: loggedOutAt, reason: "USER_LOGOUT"
    });
    return { status: "logged-out" } as const;
  });
}
