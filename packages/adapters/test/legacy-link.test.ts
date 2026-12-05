/**
 * v3.1 renamed Hades to Nexus. A project linked by v3.0 holds a `hades` server and `hades-vault`
 * markers; linking it again must leave one server and one rule, and keep everything else.
 */
import { describe, expect, it } from "vitest";
import {
  BLOCK_BEGIN,
  BLOCK_END,
  LEGACY_BLOCK_END,
  instructionBlock,
  mergeInstructionBlock,
  mergeMcpJson,
  nexusMcpEntry,
} from "../src/index";

const entry = nexusMcpEntry({ command: "node", args: ["/opt/nexus/nexus.mjs"] }, "/home/a/.nexus");
const V3_BEGIN =
  "<!-- hades-vault:begin (managed by `hades connect`; edits between the markers are replaced) -->";

describe("a project linked by v3.0", () => {
  it("replaces the old intake server with the nexus one", () => {
    const old = JSON.stringify({
      mcpServers: {
        hades: { command: "node", args: ["/opt/hades.mjs", "--home", "/h", "intake", "serve"] },
        other: { command: "x" },
      },
    });
    const servers = JSON.parse(mergeMcpJson(old, entry).text).mcpServers;
    expect(Object.keys(servers).sort()).toEqual(["nexus", "other"]);
    expect(servers.nexus).toEqual(entry);
  });

  it("keeps a server named hades that is not the intake server", () => {
    const theirs = { command: "hades-of-their-own", args: ["run"] };
    const servers = JSON.parse(
      mergeMcpJson(JSON.stringify({ mcpServers: { hades: theirs } }), entry).text,
    ).mcpServers;
    expect(servers.hades).toEqual(theirs);
    expect(servers.nexus).toEqual(entry);
  });

  it("replaces the old managed block in place and keeps the person's text", () => {
    const old = `# Mine\n\n${V3_BEGIN}\nold rule\n${LEGACY_BLOCK_END}\n\nafter\n`;
    const r = mergeInstructionBlock(old);
    expect(r.changed).toBe(true);
    expect(r.text).toBe(`# Mine\n\n${instructionBlock()}\n\nafter\n`);
    expect(r.text).not.toContain("hades-vault:");
    expect(r.text.split(BLOCK_BEGIN)).toHaveLength(2);
    expect(r.text.split(BLOCK_END)).toHaveLength(2);
  });

  it("leaves a lone old marker alone rather than guessing", () => {
    const old = `${V3_BEGIN}\nno end marker\n`;
    const r = mergeInstructionBlock(old);
    expect(r.text.startsWith(old)).toBe(true);
    expect(r.text).toContain(BLOCK_BEGIN);
  });
});
