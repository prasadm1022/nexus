import { describe } from "vitest";
import { runContract } from "./contract-suite";
import { HAS_UNIX_SOCKETS, makeHarness, type HarnessKind } from "./harness";

/**
 * HV-026: the same contract tests run in process, over a Unix domain socket and over loopback
 * TCP with a bearer secret.
 */
const KINDS: Array<[string, HarnessKind]> = [
  ["in process", "in-process"],
  ...(HAS_UNIX_SOCKETS ? [["over a Unix domain socket", "unix"] as [string, HarnessKind]] : []),
  ["over loopback TCP with a bearer secret", "tcp"],
];

for (const [name, kind] of KINDS) {
  describe(`port contract, ${name}`, () => runContract(() => makeHarness(kind)));
}
