// 미리보기: 화면(vite, 5173)을 바로 띄우고, 로컬 D1 준비 → wrangler dev(8787, /api)는 그 뒤에 병렬로.
// dist 가 없으면 wrangler 가 assets.directory 오류로 죽으므로 먼저 만든다. 한쪽이 죽어도 다른 쪽은 유지한다.
//
// 프로젝트 비밀(설정 > 환경 변수)은 BAZE 가 ~/.config/factchat/project.env 에 쓴다. wrangler dev 는 셸 환경
// 변수를 Worker 에 넘기지 않으므로 그 값을 --env-file 로 넘기고, 파일이 바뀌면(작업 중 키 저장) API 만 다시
// 띄운다. 그래서 키를 저장한 뒤 미리보기를 다시 켤 필요가 없다. 값은 /tmp 에만 쓰고 프로젝트에는 남기지 않는다.
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const SECRETS = process.env.BAZE_SECRETS_FILE ?? join(homedir(), ".config/factchat/project.env");
const WORKER_ENV = join(tmpdir(), `baze-worker-env-${process.pid}.env`);

mkdirSync("dist", { recursive: true });
const procs = new Set();
const run = (cmd, args) => {
  const p = spawn(cmd, args, { stdio: "inherit" });
  procs.add(p);
  p.on("exit", () => procs.delete(p));
  return p;
};

// project.env 는 셸 문법(export NAME='값')이라 셸이 읽은 결과를 그대로 옮긴다.
function projectSecrets() {
  if (!existsSync(SECRETS)) return {};
  const out = execFileSync("bash", ["-c", 'set -a; . "$0" >/dev/null 2>&1; env -0', SECRETS], { env: {} });
  const vars = {};
  for (const entry of out.toString("utf8").split("\0")) {
    const i = entry.indexOf("=");
    if (i <= 0) continue;
    const name = entry.slice(0, i);
    if (["PWD", "SHLVL", "_", "OLDPWD"].includes(name)) continue;
    vars[name] = entry.slice(i + 1);
  }
  return vars;
}

const quote = value => {
  for (const q of ["'", '"', "`"]) if (!value.includes(q)) return q + value + q;
  return JSON.stringify(value);
};

// .dev.vars(직접 넣은 값)를 먼저, 프로젝트 비밀을 나중에: 같은 이름이면 설정 화면의 값이 이긴다.
function envFileArgs() {
  // BAZE 의 AI 키와 주소는 project.env 가 아니라 이 프로세스의 환경에만 있을 수 있다.
  const gateway = Object.fromEntries(["BAZE_API_KEY", "BAZE_API_BASE"].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const lines = Object.entries({ ...gateway, ...projectSecrets() }).map(([k, v]) => `${k}=${quote(v)}`);
  writeFileSync(WORKER_ENV, lines.join("\n") + "\n", { mode: 0o600 });
  chmodSync(WORKER_ENV, 0o600);
  return [".env", ".dev.vars", WORKER_ENV].filter(f => existsSync(f)).flatMap(f => ["--env-file", f]);
}

let api = null;
let stopping = false;
const startApi = () => {
  api = run(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "0.0.0.0", "--port", "8787", ...envFileArgs(),
  ]);
  const self = api;
  self.on("exit", () => { if (self === api) api = null; });
};
const restartApi = () => {
  if (stopping) return;
  const old = api;
  if (!old) return startApi();
  api = null;
  old.once("exit", () => { if (!stopping) startApi(); });
  old.kill("SIGTERM");
};

run(process.execPath, ["node_modules/vite/bin/vite.js", "--strictPort"]);
run(process.execPath, ["scripts/db-init.mjs"]).on("exit", code => {
  if (code) console.error(`db-init exited ${code}; starting the API anyway`);
  startApi();
  const stamp = () => (existsSync(SECRETS) ? statSync(SECRETS).mtimeMs : 0);
  let seen = stamp();
  watchFile(SECRETS, { interval: 1000 }, () => {
    const now = stamp();
    if (now === seen) return;
    seen = now;
    console.log("[dev] 환경 변수가 바뀌어 API 를 다시 띄웁니다");
    restartApi();
  });
});
const stop = () => {
  stopping = true;
  unwatchFile(SECRETS);
  for (const p of procs) p.kill("SIGTERM");
  rmSync(WORKER_ENV, { force: true });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
