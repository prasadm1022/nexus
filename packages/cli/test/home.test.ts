/** Where the data lives after the rename, and how a v3.0 (Hades) home keeps working. */
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { chooseHome } from "../src";
import { legacyHomeNotice } from "../src/config";

const HOME = resolve("/users/a");
const has =
  (...dirs: string[]) =>
  (p: string): boolean =>
    dirs.map((d) => resolve(join(HOME, d))).includes(p);

describe("chooseHome", () => {
  const env = { HOME };

  it("prefers the flag, then NEXUS_HOME, then HADES_HOME", () => {
    const all = { HOME, NEXUS_HOME: "/n", HADES_HOME: "/h" };
    expect(chooseHome(all, "/f").home).toBe(resolve("/f"));
    expect(chooseHome(all).home).toBe(resolve("/n"));
    expect(chooseHome({ HOME, HADES_HOME: "/h" })).toEqual({
      home: resolve("/h"),
      legacy: "HADES_HOME",
      source: "env",
    });
  });

  it("uses ~/.nexus for a new user", () => {
    expect(chooseHome(env, undefined, has())).toEqual({
      home: resolve(join(HOME, ".nexus")),
      source: "default",
    });
  });

  it("keeps a v3.0 user on ~/.hades until they move it", () => {
    expect(chooseHome(env, undefined, has(".hades"))).toEqual({
      home: resolve(join(HOME, ".hades")),
      legacy: "~/.hades",
      source: "default",
    });
  });

  it("uses ~/.nexus once it exists, even if ~/.hades is still there", () => {
    expect(chooseHome(env, undefined, has(".hades", ".nexus")).home).toBe(
      resolve(join(HOME, ".nexus")),
    );
  });

  it("says so on a legacy home, and says nothing otherwise", () => {
    expect(legacyHomeNotice({ home: "/h", legacy: "HADES_HOME" })).toMatch(/NEXUS_HOME/);
    expect(legacyHomeNotice({ home: "/h", legacy: "~/.hades" })).toMatch(/~\/\.nexus/);
    expect(legacyHomeNotice({ home: "/n" })).toBeUndefined();
  });
});
