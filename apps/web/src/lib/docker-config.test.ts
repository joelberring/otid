import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const dockerignore = readFileSync(path.join(repoRoot, ".dockerignore"), "utf8");
const gitignore = readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8");
const compose = readFileSync(path.join(repoRoot, "docker-compose.prod.yml"), "utf8");

function serviceBlock(name: string): string {
  const match = new RegExp(`^ {2}${name}:[^\\n]*\\n((?:(?: {4}|\\s*#)[^\\n]*\\n|\\n)*)`, "m").exec(compose);
  if (!match) throw new Error(`Hittar inte tjänsten ${name} i docker-compose.prod.yml`);
  return match[1]!;
}
const postgresServiceBlock = () => serviceBlock("postgres");

/** Ett värde i tjänsten, med förvalet i `${VAR:-förval}` (som compose när .env inte sätter variabeln). */
function serviceValue(name: string, key: string): string | undefined {
  const raw = new RegExp(`^ {4}${key}: *(\\S+)`, "m").exec(serviceBlock(name))?.[1];
  return raw?.replace(/^\$\{[A-Z0-9_]+:-([^}]*)\}$/, "$1");
}
function megabytes(value: string | undefined): number {
  const match = /^(\d+)([mg])$/.exec(value ?? "");
  if (!match) throw new Error(`Okänt minnestak ${value}`);
  return Number(match[1]) * (match[2] === "g" ? 1024 : 1);
}

describe("Docker-bygge, .dockerignore och PostgreSQL 17 NVMe-tuning", () => {
  it("utesluter tunga volymer, SSH-nycklar och icke-byggmappar ur Docker-kontexten", () => {
    const lines = dockerignore.split(/\r?\n/).map(line => line.trim());
    for (const entry of [
      "map-cache", "media", "status", "deploy/backup-ssh",
      "fixtures", "docs", "tests", "captures", "coverage",
      ".pnpm-store", ".DS_Store", "*.partial"
    ]) {
      expect(lines, `.dockerignore saknar ${entry}`).toContain(entry);
    }
    const gitLines = gitignore.split(/\r?\n/).map(line => line.trim());
    for (const entry of ["map-cache/", "media/", "status/", "deploy/backup-ssh/"]) {
      expect(gitLines, `.gitignore saknar ${entry}`).toContain(entry);
    }
  });

  it("kopierar alla workspace-package.json före pnpm install och COPY . . efteråt för lagercachning", () => {
    const installIdx = dockerfile.indexOf("pnpm install --frozen-lockfile");
    const canvasIdx = dockerfile.indexOf("@napi-rs/canvas@");
    const copyAllIdx = dockerfile.indexOf("COPY . .");
    const buildIdx = dockerfile.indexOf("pnpm --filter @o-tid/web build");
    expect(installIdx).toBeGreaterThan(0);
    expect(canvasIdx).toBeGreaterThan(installIdx);
    expect(copyAllIdx).toBeGreaterThan(canvasIdx);
    expect(buildIdx).toBeGreaterThan(copyAllIdx);

    const beforeInstall = dockerfile.slice(0, installIdx);
    expect(beforeInstall).toContain("COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./");

    for (const group of ["apps", "packages"] as const) {
      for (const name of readdirSync(path.join(repoRoot, group))) {
        const pkgPath = path.join(repoRoot, group, name, "package.json");
        if (!existsSync(pkgPath)) continue;
        expect(beforeInstall, `Dockerfile saknar ${group}/${name}/package.json före pnpm install`)
          .toContain(`COPY ${group}/${name}/package.json ${group}/${name}/`);
      }
    }
  });

  it("ställer in ACID-säker NVMe-tuning för PostgreSQL 17 med synchronous_commit=on", () => {
    const pg = postgresServiceBlock();
    for (const flag of [
      "random_page_cost=1.1",
      "effective_io_concurrency=100",
      "shared_buffers=192MB",
      "effective_cache_size=768MB",
      "work_mem=8MB",
      "maintenance_work_mem=128MB",
      "jit=off",
      "wal_compression=zstd",
      "synchronous_commit=on"
    ]) {
      expect(pg, `postgres saknar ${flag}`).toContain(flag);
    }
    expect(pg).not.toMatch(/synchronous_commit\s*=\s*off/i);
    expect(pg).not.toMatch(/fsync\s*=\s*off/i);
    expect(pg).toContain("shm_size: 256m");
  });

  it("tävlingskvällen (2026-12-01): minnestaken ryms i CX23 och databasen och web dödas sist", () => {
    const services = ["postgres", "web", "web-public", "print-worker", "caddy", "backup", "monitor"];
    const limits = Object.fromEntries(services.map(name => [name, megabytes(serviceValue(name, "mem_limit"))]));
    // web-public2 är samma tjänst som web-public (YAML-ankaret).
    expect(compose).toMatch(/^ {2}web-public2: \*web-public$/m);
    const total = services.reduce((sum, name) => sum + limits[name]! * (name === "web-public" ? 2 : 1), 0);
    // 3 808 MB (2026-12-01); förut 4 800 MB på en server med 4 GB.
    expect(total).toBeLessThanOrEqual(3840);
    expect(limits.postgres).toBe(1024);
    expect(limits.web).toBe(1024);
    const oom = (name: string) => Number(serviceValue(name, "oom_score_adj") ?? 0);
    expect(oom("postgres")).toBeLessThan(oom("caddy"));
    expect(oom("web")).toBeLessThan(oom("caddy"));
    expect(oom("caddy")).toBeLessThan(0);
    expect(oom("web-public")).toBeGreaterThan(0);
    expect(oom("print-worker")).toBeGreaterThan(oom("web-public"));
    // Nodes heap lämnar plats för koden och buffertarna under taket.
    const heap = (name: string) => Number(/--max-old-space-size=(?:\$\{[A-Z_]+:-)?(\d+)/.exec(serviceBlock(name))?.[1]);
    expect(limits.web! - heap("web")).toBeGreaterThanOrEqual(192);
    expect(limits["web-public"]! - heap("web-public")).toBeGreaterThanOrEqual(96);
    // Databasens tak för anslutningar räcker för poolerna (web 10 + 3, web-public 8 + 8, utskriften 4 + 2, backup och migrering).
    const connections = Number(/max_connections=(\d+)/.exec(postgresServiceBlock())?.[1]);
    expect(connections).toBeGreaterThanOrEqual(10 + 3 + 8 * 2 + 4 + 2 + 5);
    expect(connections).toBeLessThanOrEqual(100);
  });
});
