/**
 * 发布新版本。
 *
 * 构建带签名的 Windows 安装包，生成更新清单 latest.json，
 * 再把安装包、签名（.sig）和清单一起发布到 GitHub Release。
 * 已安装的应用通过「最新 Release 里的 latest.json」发现并下载新版本。
 *
 * 用法：pnpm release --notes <发布说明（Markdown 文件）>
 *
 * 环境变量：
 * - TAURI_SIGNING_PRIVATE_KEY：签名私钥，内容或文件路径（必需）
 * - TAURI_SIGNING_PRIVATE_KEY_PASSWORD：私钥密码，没有则不设
 * - GH_TOKEN / GITHUB_TOKEN：访问 GitHub 的令牌；不设时使用 Git 凭据管理器中 github.com 的凭据
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(repoRoot, "src-tauri", "tauri.conf.json"), "utf8"));
const bundleDir = join(repoRoot, "src-tauri", "target", "release", "bundle", "nsis");

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

class ReleaseError extends Error {}

function run(command, args) {
  // 构建可能耗时数分钟。等待子进程时要让 Node 继续处理 GitHub 连接的关闭事件。
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new ReleaseError(`${command} ${args.join(" ")} 失败（${signal ?? `退出码 ${code}`}）`));
      }
    });
  });
}

function capture(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8" });
  if (result.status !== 0) {
    throw new ReleaseError(`${command} ${args.join(" ")} 失败：${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

/** 三处版本号必须一致，否则安装包、应用自报的版本与更新清单会对不上 */
function readVersion() {
  const versions = {
    "package.json": JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).version,
    "src-tauri/tauri.conf.json": config.version,
    "src-tauri/Cargo.toml": /^version\s*=\s*"([^"]+)"/m.exec(
      readFileSync(join(repoRoot, "src-tauri", "Cargo.toml"), "utf8"),
    )?.[1],
  };
  const unique = new Set(Object.values(versions));
  if (unique.size !== 1 || typeof [...unique][0] !== "string") {
    throw new ReleaseError(`版本号不一致，请先统一：${JSON.stringify(versions)}`);
  }
  return [...unique][0];
}

function readNotes(argv) {
  const index = argv.indexOf("--notes");
  const path = index === -1 ? undefined : argv[index + 1];
  if (path === undefined) {
    throw new ReleaseError("请用 --notes 指定发布说明（Markdown 文件）");
  }
  const notes = readFileSync(resolve(process.cwd(), path), "utf8").trim();
  if (notes === "") {
    throw new ReleaseError("发布说明不能为空");
  }
  return notes;
}

/** Tauri 将整份 minisign 文本编码为 base64。解码后第二行包含密钥编号。 */
function assertSignatureMatches(signature, version) {
  const decodeLines = (value) => Buffer.from(value, "base64").toString("utf8").split(/\r?\n/);
  const [, encodedKey] = decodeLines(config.plugins.updater.pubkey);
  const [, encodedSignature, comment] = decodeLines(signature);
  const publicKey = Buffer.from(encodedKey ?? "", "base64");
  const signed = Buffer.from(encodedSignature ?? "", "base64");
  if (
    publicKey.length !== 42 || signed.length !== 74 ||
    !publicKey.subarray(2, 10).equals(signed.subarray(2, 10))
  ) {
    throw new ReleaseError("更新签名与 tauri.conf.json 里的更新公钥不是同一对密钥");
  }
  if (!comment?.startsWith("trusted comment: ") || !comment.split("\t").includes(`version:${version}`)) {
    throw new ReleaseError(`更新签名未绑定到版本 ${version}`);
  }
}

/** 从 Git 推送地址里取出 owner/repo */
function readGitHubRepo(remote) {
  const match = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(remote);
  if (match === null) {
    throw new ReleaseError(`无法从远程地址 ${remote} 识别 GitHub 仓库`);
  }
  return { owner: match[1], repo: match[2] };
}

function readGitHubToken() {
  const fromEnv = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (fromEnv) {
    return fromEnv;
  }
  const filled = spawnSync("git", ["credential", "fill"], {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf8",
    env: { ...process.env, GCM_INTERACTIVE: "never", GIT_TERMINAL_PROMPT: "0" },
  });
  const line = (filled.stdout ?? "")
    .split(/\r?\n/)
    .find((candidate) => candidate.startsWith("password="));
  if (!line) {
    throw new ReleaseError("没有可用的 GitHub 凭据：请设置 GH_TOKEN，或先用 Git 登录 GitHub");
  }
  return line.slice("password=".length);
}

function createGitHubClient(token, { owner, repo }) {
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const uploads = `https://uploads.github.com/repos/${owner}/${repo}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "User-Agent": "arimark-release",
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  async function status(url) {
    const response = await fetch(url, { headers, redirect: "manual" });
    await response.text();
    return response.status;
  }

  async function call(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { ...headers, ...(options.headers ?? {}) },
      redirect: "manual",
    });
    const text = await response.text();
    if (!response.ok) {
      throw new ReleaseError(
        `${options.method ?? "GET"} ${url} 返回 ${response.status}：${text.slice(0, 400)}`,
      );
    }
    return text ? JSON.parse(text) : null;
  }

  async function upload(releaseId, path) {
    const bytes = readFileSync(path);
    const asset = await call(
      `${uploads}/releases/${releaseId}/assets?name=${encodeURIComponent(basename(path))}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
      },
    );
    if (asset.state !== "uploaded" || asset.size !== bytes.length) {
      throw new ReleaseError(`${asset.name} 上传后的状态或大小与本地不一致`);
    }
    console.log(`已上传 ${asset.name}（${bytes.length} 字节）`);
  }

  return { api, status, call, upload };
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function main() {
  const notes = readNotes(process.argv.slice(2));
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY) {
    throw new ReleaseError("请设置 TAURI_SIGNING_PRIVATE_KEY：更新包必须签名，否则已安装的应用不会接受");
  }
  const version = readVersion();
  const tag = `v${version}`;
  const installerName = `${config.productName}_${version}_x64-setup.exe`;
  const installerPath = join(bundleDir, installerName);
  const signaturePath = `${installerPath}.sig`;
  const manifestPath = join(bundleDir, "latest.json");
  console.log(`准备发布 ${tag}`);

  if (capture("git", ["status", "--porcelain"]) !== "") {
    throw new ReleaseError("工作区有未提交的改动，请先提交");
  }
  const commit = capture("git", ["rev-parse", "HEAD"]);
  const remote = capture("git", ["remote", "get-url", "--push", "origin"]);
  const remoteCommit = capture("git", ["ls-remote", "--exit-code", remote, "refs/heads/main"])
    .split("\t")[0];
  if (commit !== remoteCommit) {
    throw new ReleaseError("本地 main 与 origin/main 不一致，请先推送");
  }
  const { owner, repo } = readGitHubRepo(remote);
  const github = createGitHubClient(readGitHubToken(), { owner, repo });
  const existing = await github.status(`${github.api}/releases/tags/${tag}`);
  if (existing !== 404) {
    throw new ReleaseError(existing === 200
      ? `GitHub 上已经有 ${tag}，请先升级版本号`
      : `无法确认 GitHub 上的版本状态（HTTP ${existing}）`);
  }

  // 先显式安装依赖，避免 pnpm 在运行脚本前自行安装
  await run("pnpm", ["install", "--frozen-lockfile"]);
  // 清掉旧产物：没有它们，签名与安装包对不上时就无法蒙混过关
  rmSync(installerPath, { force: true });
  rmSync(signaturePath, { force: true });
  // 直接执行本地 CLI，避免 pnpm 消耗传给 Cargo 的参数分隔符。
  await run("node", [
    "node_modules/@tauri-apps/cli/tauri.js", "build", "--ci", "--bundles", "nsis", "--config", "scripts/tauri.release.json",
    "--", "--locked",
  ]);
  if (!existsSync(signaturePath)) {
    throw new ReleaseError("没有生成更新签名：请确认构建时能读到 TAURI_SIGNING_PRIVATE_KEY");
  }
  const signature = readFileSync(signaturePath, "utf8");
  assertSignatureMatches(signature, version);

  const installerBytes = readFileSync(installerPath);
  const digest = sha256(installerBytes);
  const downloadUrl =
    `https://github.com/${owner}/${repo}/releases/download/${tag}/${installerName}`;
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        version,
        notes,
        pub_date: new Date().toISOString(),
        platforms: {
          "windows-x86_64": { signature: signature.trim(), url: downloadUrl },
        },
      },
      null,
      2,
    )}\n`,
  );
  console.log(`已生成更新清单；安装包 ${installerName} 的 SHA-256：${digest}`);

  const draft = await github.call(`${github.api}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      target_commitish: commit,
      name: `${config.productName} ${tag}`,
      body: [
        notes,
        "",
        "## 下载",
        "",
        "| 文件 | 说明 |",
        "| --- | --- |",
        `| \`${installerName}\` | Windows x64 安装程序 |`,
        `| \`${installerName}.sig\` | 更新签名，供应用内自动更新校验 |`,
        "| `latest.json` | 更新清单，供应用内自动更新检查 |",
        "",
        `SHA-256（安装包）：\`${digest}\``,
      ].join("\n"),
      draft: true,
      prerelease: false,
    }),
  });
  console.log(`已创建草稿 Release（id ${draft.id}）`);

  try {
    for (const path of [installerPath, signaturePath, manifestPath]) {
      await github.upload(draft.id, path);
    }
    const published = await github.call(`${github.api}/releases/${draft.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draft: false, make_latest: "true" }),
    });
    console.log(`已发布 ${published.html_url}`);
  } catch (error) {
    console.error(`发布未完成：草稿保留在 GitHub 上（id ${draft.id}），请检查后删除或重新发布。`);
    throw error;
  }

  // 从公网回读一遍，确认别人下载到的就是刚构建的安装包
  let downloaded = null;
  for (let attempt = 0; attempt < 5 && downloaded === null; attempt += 1) {
    const response = await fetch(downloadUrl);
    if (response.ok) {
      downloaded = Buffer.from(await response.arrayBuffer());
    } else {
      await sleep(2000);
    }
  }
  if (downloaded === null || sha256(downloaded) !== digest) {
    throw new ReleaseError("回读的安装包与本地不一致，请检查 GitHub 上的附件");
  }
  console.log(`回读校验通过：${tag}`);
}

main().catch((error) => {
  console.error(error instanceof ReleaseError ? `发布失败：${error.message}` : error);
  process.exitCode = 1;
});
