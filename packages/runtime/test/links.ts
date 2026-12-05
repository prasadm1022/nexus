/**
 * Symbolic links in tests. Windows lets a process make one only with admin rights or Developer
 * Mode (GitHub's Windows runners have both). Where it cannot, a test that needs one is reported as
 * skipped, with the reason, instead of failing on EPERM. Everywhere else nothing changes.
 */
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TestRunner } from "vitest";

function probe(): boolean {
  if (process.platform !== "win32") return true;
  const dir = mkdtempSync(join(tmpdir(), "hv-link-probe-"));
  try {
    writeFileSync(join(dir, "t"), "");
    symlinkSync(join(dir, "t"), join(dir, "l"));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Whether this process can make symbolic links. */
export const CAN_SYMLINK = probe();

const REASON = "symbolic links need admin rights or Developer Mode on Windows";

/** Skip the running test when symbolic links cannot be made here. */
export function needSymlinks(): void {
  if (CAN_SYMLINK) return;
  const test = TestRunner.getCurrentTest() as unknown as
    { context?: { skip: (note: string) => never } } | undefined;
  if (test?.context) test.context.skip(REASON);
  throw new Error(REASON);
}

/** `symlinkSync`, or skip the running test where links cannot be made. */
export function symlinkOrSkip(target: string, path: string, type?: "file" | "dir"): void {
  needSymlinks();
  symlinkSync(target, path, type);
}

/** `fs/promises` `symlink`, or skip the running test where links cannot be made. */
export async function symlinkOrSkipAsync(
  target: string,
  path: string,
  type?: "file" | "dir",
): Promise<void> {
  needSymlinks();
  await symlink(target, path, type);
}
