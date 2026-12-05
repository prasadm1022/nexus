import { For, Show, createResource, createSignal, onMount } from "solid-js";
import { ApiError, apiGet, apiPost, getSession, type SessionInfo } from "../../data/api";
import { Card, Empty, KeyVal, Tag } from "../kit";
import { sx } from "../sx";

/**
 * Setup: where the data lives, which coding agents and LLMs this machine has, and the way to the
 * approval console. Everything here goes through `nexus dashboard`; nothing is decided in the
 * browser. A move needs the vault passphrase, a connect shows the exact change first, and approvals
 * open in the console with its own presence check.
 */

interface Storage {
  home: string;
  files: number;
  bytes: number;
  fixed: string | null;
  moving: boolean;
}

interface Folders {
  path: string;
  parent: string | null;
  folders: { name: string; path: string }[];
}

interface AgentRow {
  id: string;
  name: string;
  kind: "agent" | "local-llm" | "cloud-key";
  found: boolean;
  evidence: string[];
  models?: string[];
  connectable: boolean;
  note?: string;
  config?: { file: string; state: "absent" | "connected" | "different" | "unreadable" };
}

interface Plan {
  agent: string;
  action: "connect" | "disconnect";
  file: string;
  diff: string;
  changed: boolean;
  base: string;
}

const message = (e: unknown): string =>
  e instanceof ApiError ? e.message : e instanceof Error ? e.message : "something went wrong";

function size(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function StorageCard(props: { session: SessionInfo }) {
  const [info, { refetch }] = createResource(() => apiGet<Storage>("/v1/settings/storage"));
  const [target, setTarget] = createSignal("");
  const [problem, setProblem] = createSignal<string | null>(null);
  const [pass, setPass] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<{ ok: boolean; text: string } | null>(null);
  const [browse, setBrowse] = createSignal<Folders | null>(null);

  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  const onTarget = (v: string) => {
    setTarget(v);
    setResult(null);
    clearTimeout(checkTimer);
    checkTimer = setTimeout(async () => {
      if (!v.trim()) return setProblem(null);
      try {
        const r = await apiGet<{ problem: string | null }>(
          `/v1/settings/storage/check?to=${encodeURIComponent(v.trim())}`,
        );
        setProblem(r.problem);
      } catch (e) {
        setProblem(message(e));
      }
    }, 250);
  };

  const open = async (path?: string) => {
    try {
      setBrowse(
        await apiGet<Folders>(
          `/v1/settings/folders${path ? `?path=${encodeURIComponent(path)}` : ""}`,
        ),
      );
    } catch (e) {
      setResult({ ok: false, text: message(e) });
    }
  };

  const move = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await apiPost<{ to: string; files: number; retiredTo?: string; warning?: string }>(
        "/v1/settings/storage/move",
        { to: target().trim(), passphrase: pass() },
      );
      setResult({
        ok: true,
        text: `Moved ${r.files} file(s) to ${r.to}.${r.retiredTo ? ` The old folder is now ${r.retiredTo}; delete it when you are sure.` : ""}${r.warning ? ` ${r.warning}` : ""}`,
      });
      setTarget("");
      void refetch();
    } catch (e) {
      setResult({ ok: false, text: message(e) });
    } finally {
      setPass("");
      setBusy(false);
    }
  };

  return (
    <Card title="Storage location" actions={<span class="micro">{props.session.version}</span>}>
      <Show when={info()} fallback={<Empty>Reading…</Empty>}>
        {(s) => (
          <>
            <KeyVal
              k="Data folder"
              v={
                <span class="mono truncate" title={s().home}>
                  {s().home}
                </span>
              }
            />
            <KeyVal k="Size" v={`${size(s().bytes)} in ${s().files} file(s)`} />
            <Show when={!s().fixed} fallback={<p class="note">{s().fixed}</p>}>
              <div class="field">
                <label for="move-to">Move it to</label>
                <div class="field-row">
                  <input
                    id="move-to"
                    type="text"
                    spellcheck={false}
                    placeholder="a new, empty folder"
                    value={target()}
                    onInput={(e) => onTarget(e.currentTarget.value)}
                  />
                  <button class="btn sm" onClick={() => void open(target() || undefined)}>
                    Browse
                  </button>
                </div>
                <Show when={problem()}>
                  <p class="note bad">{problem()}</p>
                </Show>
              </div>
              <Show when={browse()}>
                {(b) => (
                  <div class="picker">
                    <div class="picker-head">
                      <span class="mono truncate" title={b().path}>
                        {b().path}
                      </span>
                      <button
                        class="btn sm"
                        onClick={() => {
                          onTarget(b().path);
                          setBrowse(null);
                        }}
                      >
                        Use this folder
                      </button>
                    </div>
                    <ul>
                      <Show when={b().parent}>
                        {(parent) => (
                          <li>
                            <button class="link" onClick={() => void open(parent())}>
                              ..
                            </button>
                          </li>
                        )}
                      </Show>
                      <For each={b().folders}>
                        {(f) => (
                          <li>
                            <button class="link" onClick={() => void open(f.path)}>
                              {f.name}
                            </button>
                          </li>
                        )}
                      </For>
                    </ul>
                  </div>
                )}
              </Show>
              <div class="field">
                <label for="move-pass">Vault passphrase (to confirm it is you)</label>
                <input
                  id="move-pass"
                  type="password"
                  autocomplete="current-password"
                  value={pass()}
                  onInput={(e) => setPass(e.currentTarget.value)}
                />
              </div>
              <button
                class="btn primary"
                disabled={busy() || !target().trim() || !pass() || problem() !== null}
                onClick={() => void move()}
              >
                {busy() ? "Moving…" : "Move data"}
              </button>
              <p class="note">
                vaultd stops, every file is copied and checked, then Nexus switches to the new
                folder. On any failure nothing changes. The old folder is renamed, not deleted.
              </p>
            </Show>
            <Show when={result()}>
              {(r) => <p class={`note ${r().ok ? "good" : "bad"}`}>{r().text}</p>}
            </Show>
          </>
        )}
      </Show>
    </Card>
  );
}

const STATE_TAG: Record<string, { tone: "lime" | "amber" | "alert" | "cyan"; text: string }> = {
  connected: { tone: "lime", text: "connected" },
  absent: { tone: "cyan", text: "not connected" },
  different: { tone: "amber", text: "changed outside Nexus" },
  unreadable: { tone: "alert", text: "config not readable" },
};

function AgentsCard() {
  const [rows, { refetch }] = createResource(() => apiGet<AgentRow[]>("/v1/agents"));
  const [plan, setPlan] = createSignal<Plan | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal<{ ok: boolean; text: string } | null>(null);

  const ask = async (agent: string, action: "connect" | "disconnect") => {
    setNote(null);
    try {
      const p = await apiPost<Plan>("/v1/agents/plan", { agent, action });
      if (!p.changed) setNote({ ok: true, text: `${p.file}: nothing to change.` });
      else setPlan(p);
    } catch (e) {
      setNote({ ok: false, text: message(e) });
    }
  };

  const confirm = async () => {
    const p = plan();
    if (!p) return;
    setBusy(true);
    try {
      const r = await apiPost<{ file: string; backup?: string }>("/v1/agents/apply", {
        agent: p.agent,
        action: p.action,
        base: p.base,
      });
      setNote({
        ok: true,
        text: `${p.action === "connect" ? "Connected" : "Disconnected"}. Restart the agent to pick it up.${r.backup ? ` Backup: ${r.backup}` : ""}`,
      });
      setPlan(null);
      void refetch();
    } catch (e) {
      setNote({ ok: false, text: message(e) });
    } finally {
      setBusy(false);
    }
  };

  const group = (kind: AgentRow["kind"]) =>
    (rows() ?? []).filter((r) => r.kind === kind && r.found);

  return (
    <Card
      title="Agents & LLMs"
      actions={
        <button class="btn sm ghost" onClick={() => void refetch()}>
          Rescan
        </button>
      }
    >
      <Show when={!rows.loading || rows()} fallback={<Empty>Looking around this machine…</Empty>}>
        <Show when={rows.error}>
          <p class="note bad">{message(rows.error)}</p>
        </Show>
        <h4 class="sub-head">Coding agents</h4>
        <Show when={group("agent").length} fallback={<p class="note">None found.</p>}>
          <For each={group("agent")}>
            {(r) => (
              <div class="agent-row">
                <div class="agent-main">
                  <strong>{r.name}</strong>
                  <span class="micro truncate" title={r.evidence.join("\n")}>
                    {r.evidence[0]}
                  </span>
                </div>
                <Show when={r.config} fallback={<span class="micro">{r.note ?? ""}</span>}>
                  {(c) => (
                    <>
                      <Tag tone={STATE_TAG[c().state]?.tone}>{STATE_TAG[c().state]?.text}</Tag>
                      <Show
                        when={c().state === "connected"}
                        fallback={
                          <button
                            class="btn sm primary"
                            disabled={c().state === "unreadable"}
                            onClick={() => void ask(r.id, "connect")}
                          >
                            Connect
                          </button>
                        }
                      >
                        <button class="btn sm" onClick={() => void ask(r.id, "disconnect")}>
                          Disconnect
                        </button>
                      </Show>
                    </>
                  )}
                </Show>
              </div>
            )}
          </For>
        </Show>

        <Show when={plan()}>
          {(p) => (
            <div class="plan">
              <p>
                {p().action === "connect" ? "Connecting" : "Disconnecting"} changes{" "}
                <span class="mono">{p().file}</span>. A backup is kept beside it.
              </p>
              <pre class="diff">
                <For each={p().diff.split("\n")}>
                  {(line) => (
                    <span class={line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : ""}>
                      {line}
                      {"\n"}
                    </span>
                  )}
                </For>
              </pre>
              <div class="field-row">
                <button class="btn primary" disabled={busy()} onClick={() => void confirm()}>
                  Apply this change
                </button>
                <button class="btn ghost" onClick={() => setPlan(null)}>
                  Cancel
                </button>
              </div>
              <p class="note">
                A connected agent can only submit drafts. You still confirm every goal in the
                approval console.
              </p>
            </div>
          )}
        </Show>
        <Show when={note()}>
          {(n) => <p class={`note ${n().ok ? "good" : "bad"}`}>{n().text}</p>}
        </Show>

        <h4 class="sub-head">Local models</h4>
        <Show
          when={group("local-llm").length}
          fallback={<p class="note">No Ollama or LM Studio found.</p>}
        >
          <For each={group("local-llm")}>
            {(r) => (
              <div class="agent-row">
                <div class="agent-main">
                  <strong>{r.name}</strong>
                  <span class="micro">
                    {r.models?.length ? r.models.slice(0, 6).join(", ") : (r.note ?? r.evidence[0])}
                  </span>
                </div>
              </div>
            )}
          </For>
        </Show>

        <h4 class="sub-head">Cloud keys in your environment</h4>
        <Show when={group("cloud-key").length} fallback={<p class="note">None set.</p>}>
          <For each={group("cloud-key")}>
            {(r) => (
              <div class="agent-row">
                <div class="agent-main">
                  <strong>{r.name}</strong>
                  <span class="micro">{r.evidence.join(", ")} (only the name is read)</span>
                </div>
              </div>
            )}
          </For>
        </Show>
      </Show>
    </Card>
  );
}

function ApprovalsCard(props: { session: SessionInfo }) {
  const [err, setErr] = createSignal<string | null>(null);
  const openConsole = async () => {
    setErr(null);
    try {
      const r = await apiPost<{ url: string }>("/v1/console/link");
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setErr(message(e));
    }
  };
  return (
    <Card title="Approvals">
      <p class="note" style={sx({ marginTop: 0 })}>
        Goals from agents, spending and anything irreversible wait for you in the approval console,
        which asks for your passphrase on every decision.
      </p>
      <button
        class="btn primary"
        disabled={!props.session.vaultd}
        onClick={() => void openConsole()}
      >
        Open approval console
      </button>
      <Show when={!props.session.vaultd}>
        <p class="note">vaultd is not running: start it with nexus vault start.</p>
      </Show>
      <Show when={err()}>
        <p class="note bad">{err()}</p>
      </Show>
    </Card>
  );
}

export function SetupPanel() {
  const [session, setSession] = createSignal<SessionInfo | null | undefined>(undefined);
  onMount(async () => setSession(await getSession()));
  return (
    <div class="mode-panel">
      <Show when={session() !== undefined} fallback={<Empty>Connecting…</Empty>}>
        <Show
          when={session()}
          fallback={
            <Empty>
              Setup works when Nexus serves this page: run <code>nexus dashboard</code>.
            </Empty>
          }
        >
          {(s) => (
            <div class="grid-2">
              <div class="col">
                <StorageCard session={s()} />
                <ApprovalsCard session={s()} />
              </div>
              <div class="col">
                <AgentsCard />
              </div>
            </div>
          )}
        </Show>
      </Show>
    </div>
  );
}
