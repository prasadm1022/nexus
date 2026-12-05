/* global setInterval, URL */
// Throwaway mock of the Nexus runtime, used only to prove that
// VITE_NEXUS_SOURCE=vault drives the console end to end.
import http from "node:http";

const TS = Date.now();
const DAY = 86_400_000;
const src = "vault";

const department = {
  id: "dev",
  name: "Engineering",
  short: "ENG",
  wave: 1,
  status: "live",
  charter: "Ship the console",
  x: 40,
  y: 240,
  w: 350,
  h: 234,
  hue: 150,
  headSeatId: "s1",
};

const seats = [
  {
    id: "s1",
    codename: "ATLAS",
    roleId: "eng-lead",
    roleLabel: "ENGINEERING LEAD",
    deptId: "dev",
    avatarSeed: 12345,
    tier: "G2",
    brain: "specialist",
    status: "idle",
    since: TS - 60_000,
    runs: 12,
    passRate: 0.91,
    costPerRun: 0.42,
    violations: 0,
    skills: ["typescript", "review"],
    standing: true,
  },
  {
    id: "s2",
    codename: "PERSEPHONE",
    roleId: "eng-1",
    roleLabel: "SENIOR ENGINEER",
    deptId: "dev",
    avatarSeed: 998877,
    tier: "G1",
    brain: "teacher",
    status: "idle",
    since: TS - 120_000,
    runs: 4,
    passRate: 0.72,
    costPerRun: 1.1,
    violations: 1,
    skills: ["typescript"],
    standing: true,
  },
];

const goal = {
  id: "g1",
  title: "Ship the trace adapter",
  charter: "One event stream, two producers",
  priority: 0,
  state: "active",
  progress: 0.4,
  budgetUsd: 400,
  spentUsd: 120,
  deadline: TS + 6 * DAY,
  leadDeptId: "dev",
};

const project = {
  id: "p1",
  goalId: "g1",
  deptId: "dev",
  title: "Trace adapter v0",
  state: "active",
  progress: 0.4,
  hue: 150,
  ticketIds: ["t1"],
};

const ticket = {
  id: "t1",
  projectId: "p1",
  deptId: "dev",
  kind: "task",
  title: "Publish the SSE contract",
  state: "in_progress",
  assignee: "s1",
  priority: 1,
  attempt: 0,
  evidence: false,
  costUsd: 0.31,
  createdAt: TS - 900_000,
  updatedAt: TS - 60_000,
};

const envelope = {
  id: "env_dev",
  scope: "department",
  name: "Engineering",
  deptId: "dev",
  llmUsd: 1180,
  computeUsd: 60,
  externalUsd: 0,
  seatHours: 26,
  capLlmUsd: 4000,
  capComputeUsd: 400,
  capExternalUsd: 100,
  capSeatHours: 120,
};

const companyEnvelope = {
  id: "env_company",
  scope: "company",
  name: "Nexus",
  llmUsd: 1180,
  computeUsd: 60,
  externalUsd: 0,
  seatHours: 26,
  capLlmUsd: 26_000,
  capComputeUsd: 4000,
  capExternalUsd: 2000,
  capSeatHours: 2000,
};

const taskTypes = [
  {
    id: "tt1",
    label: "trace contract",
    deptId: "dev",
    level: 1,
    shadowRuns: 9,
    heldOutPass: 0.78,
    assistedRuns: 14,
    costPerRun: 0.38,
    teacherShare: 0.5,
    trend: [3, 4, 2, 5, 6, 4, 7, 8, 6, 9, 7, 10],
  },
];

const daily = Array.from({ length: 10 }, (_, i) => ({
  day: new Date(TS - (9 - i) * DAY).toISOString().slice(5, 10),
  usd: 90 + i * 7,
  runs: 40 + i * 3,
  teacherRuns: 20 + i,
  ticketsDone: 4 + (i % 3),
}));

const snapshot = {
  t: "company.boot",
  id: "boot_mock",
  ts: TS,
  source: src,
  departments: [department],
  seats,
  goals: [goal],
  projects: [project],
  tickets: [ticket],
  envelopes: [companyEnvelope, envelope],
  taskTypes,
  daily,
};

const clients = new Set();
let seq = 0;

function broadcast(event) {
  seq += 1;
  const payload = `id: ${seq}\ndata: ${JSON.stringify({ ...event, id: `ev${seq}`, ts: TS + seq * 1000, source: src })}\n\n`;
  for (const res of clients) res.write(payload);
}

const tools = ["READ", "EDIT", "BASH", "PLAN", "CHECK"];
let n = 0;

setInterval(() => {
  n += 1;
  const seat = seats[n % 2];
  if (n % 4 === 1) {
    broadcast({
      t: "seat.status",
      seatId: seat.id,
      status: "working",
      activity: `drafting step ${n}`,
    });
    broadcast({
      t: "turn.start",
      seatId: seat.id,
      ticketId: "t1",
      activity: `drafting the trace contract`,
    });
  } else if (n % 4 === 3) {
    broadcast({
      t: "run.completed",
      run: {
        id: `run${n}`,
        seatId: seat.id,
        deptId: "dev",
        ticketId: "t1",
        ts: TS + n * 1000,
        model: seat.brain === "teacher" ? "claude-opus-5-5" : "nexus-qwen-7b",
        teacher: seat.brain === "teacher",
        tier: seat.tier,
        usd: 0.02 + (n % 7) * 0.06,
        tokensIn: 12_000,
        tokensOut: 1800,
        ms: 4200,
        outcome: "ok",
        summary: `streamed bootstrap for ${seat.codename.toLowerCase()}`,
        tool: tools[n % tools.length],
      },
    });
    broadcast({ t: "seat.status", seatId: seat.id, status: "idle", activity: undefined });
  } else if (n % 11 === 0) {
    broadcast({
      t: "approval.created",
      approval: {
        id: `ap${n}`,
        kind: "money",
        subject: "Extend the dev envelope by $400",
        detail: "Trace work is at 92% of the department cap.",
        usd: 400,
        risk: "medium",
        createdAt: TS,
        expiresAt: TS + 90_000,
        state: "pending",
        seatId: "s1",
        deptId: "dev",
        restatedFrom: "org_envelopes.dev.llm_usd",
      },
    });
  }
}, 700);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }

  if (url.pathname === "/v1/trace/snapshot") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(snapshot));
    return;
  }

  if (url.pathname === "/v1/trace/stream") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(": connected\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  if (url.pathname === "/v1/trace/events") {
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ events: [], cursor: 0 }));
    return;
  }

  if (url.pathname.startsWith("/v1/operator/")) {
    console.log("[mock] operator", url.pathname, "from", req.headers.origin ?? "-");
    res.writeHead(204).end();
    return;
  }

  res.writeHead(404).end("no route");
});

server.listen(8787, "127.0.0.1", () =>
  console.log("[mock] vault runtime on http://127.0.0.1:8787"),
);
