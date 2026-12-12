import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectDir = path.resolve(__dirname, "..");

const vitestBin = path.join(projectDir, "node_modules", "vitest", "vitest.mjs");
const vitestConfigs = ["vitest.unit.config.ts", "vitest.config.ts"];

const childEnvironmentKeys = [
  "PATH",
  "PATHEXT",
  "ComSpec",
  "SystemRoot",
  "TEMP",
  "TMP",
  "USERPROFILE",
];

const childEnvironment = Object.fromEntries(
  childEnvironmentKeys
    .filter((key) => typeof process.env[key] === "string")
    .map((key) => [key, process.env[key]]),
);

for (const config of vitestConfigs) {
  const child = spawn(
    process.execPath,
    [vitestBin, "run", "--config", config],
    {
      cwd: projectDir,
      env: childEnvironment,
      stdio: "inherit",
    },
  );

  const exitCode = await new Promise((resolve) => {
    child.on("error", (error) => {
      console.error(`Could not start Vitest with ${config}:`, error);
      resolve(1);
    });
    child.on("exit", (code, signal) => {
      resolve(signal ? 1 : code ?? 1);
    });
  });

  if (exitCode !== 0) {
    process.exitCode = Number(exitCode);
    break;
  }
}
