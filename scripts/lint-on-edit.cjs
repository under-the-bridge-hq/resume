const { execFileSync, spawnSync } = require("node:child_process");
const { readFileSync, realpathSync } = require("node:fs");
const path = require("node:path");

function gitPath(cwd, option) {
  return execFileSync("git", ["rev-parse", "--path-format=absolute", option], {
    cwd,
    encoding: "utf8",
  }).trimEnd();
}

function lintAfterEdit({ cwd, tool_name, tool_input }) {
  if (!["Edit", "Write", "apply_patch"].includes(tool_name)) return;
  if (!path.isAbsolute(cwd)) throw new Error("フック入力の cwd には絶対パスが必要です");

  // cwd が別のリポジトリに移っている場合は、そこの npm スクリプトを起動しない。
  if (gitPath(cwd, "--git-common-dir") !== gitPath(__dirname, "--git-common-dir")) return;
  const root = gitPath(cwd, "--show-toplevel");

  // apply_patch は複数ファイルを編集でき、個別の file_path を渡さない。
  if (tool_name !== "apply_patch") {
    const edited = path.resolve(cwd, tool_input.file_path);
    if (path.basename(edited) !== "README.md") return;
    if (realpathSync(path.dirname(edited)) !== path.join(root, "docs")) return;
  }

  const result = spawnSync("npm", ["--silent", "run", "lint"], {
    cwd: root,
    stdio: ["ignore", 2, 2],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("npm run lint が失敗しました");
}

try {
  lintAfterEdit(JSON.parse(readFileSync(0, "utf8")));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
