import type { ApprovalKind, Department, ReservedClass, TicketKind, Tier } from "./contract";

/* ------------------------------------------------------------------ *
 * The org — mirrors the department table in the original survey
 * ------------------------------------------------------------------ */

interface DeptSpec {
  id: string;
  name: string;
  short: string;
  wave: 1 | 2 | 3;
  status: Department["status"];
  charter: string;
  hue: number;
  roles: string[];
  headcount: number;
}

export const DEPT_SPECS: DeptSpec[] = [
  {
    id: "exec",
    name: "Executive Office",
    short: "EXECUTIVE",
    wave: 1,
    status: "live",
    charter: "Intake, charters, routing and portfolio control",
    hue: 74,
    roles: ["Chief of Staff", "Intake Analyst", "Product Manager"],
    headcount: 3,
  },
  {
    id: "dev",
    name: "Software Development",
    short: "ENGINEERING",
    wave: 1,
    status: "live",
    charter: "Build and maintain software; draft PRs only",
    hue: 88,
    roles: ["Tech Lead", "Architect", "Implementer", "Reviewer"],
    headcount: 4,
  },
  {
    id: "rnd",
    name: "Research & Development",
    short: "R&D",
    wave: 1,
    status: "live",
    charter: "Cited research, proofs of concept, skill evaluation",
    hue: 190,
    roles: ["Researcher", "Analyst", "Citation Checker"],
    headcount: 3,
  },
  {
    id: "hr",
    name: "People & Academy",
    short: "HR",
    wave: 1,
    status: "live",
    charter: "Role catalog, staffing, evaluation, learning loop",
    hue: 320,
    roles: ["Talent Partner", "Eval Reviewer", "Trainer"],
    headcount: 3,
  },
  {
    id: "ops",
    name: "Operations",
    short: "OPS",
    wave: 2,
    status: "staffing",
    charter: "Release, platform, SRE and incident response",
    hue: 208,
    roles: ["Release Lead", "SRE", "Incident Analyst"],
    headcount: 3,
  },
  {
    id: "security",
    name: "Security",
    short: "SECURITY",
    wave: 2,
    status: "live",
    charter: "AppSec, red team, detection; can veto releases",
    hue: 8,
    roles: ["Security Lead", "Red Teamer", "Detection Engineer"],
    headcount: 3,
  },
  {
    id: "finance",
    name: "Finance",
    short: "FINANCE",
    wave: 2,
    status: "live",
    charter: "Books, invoices, FP&A and spend control; drafts payments",
    hue: 44,
    roles: ["Controller", "FP&A Analyst", "Spend Auditor"],
    headcount: 3,
  },
  {
    id: "qa",
    name: "QA & Internal Audit",
    short: "QA / AUDIT",
    wave: 2,
    status: "live",
    charter: "Deterministic vault checks the core cannot change",
    hue: 260,
    roles: ["Auditor", "Eval Re-runner", "Ledger Auditor"],
    headcount: 3,
  },
  {
    id: "data",
    name: "Data & Analytics",
    short: "DATA",
    wave: 2,
    status: "staffing",
    charter: "Read-only analytics and data quality",
    hue: 168,
    roles: ["Analytics Engineer", "Data Steward"],
    headcount: 2,
  },
  {
    id: "marketing",
    name: "Marketing",
    short: "MARKETING",
    wave: 3,
    status: "gated",
    charter: "Content, listening and campaigns; opt-in lists only",
    hue: 292,
    roles: ["Content Lead", "Campaign Manager"],
    headcount: 2,
  },
  {
    id: "legal",
    name: "Legal & Compliance",
    short: "LEGAL",
    wave: 3,
    status: "gated",
    charter: "Provider terms, consent, licence and trading compliance",
    hue: 32,
    roles: ["Compliance Reviewer", "Policy Analyst"],
    headcount: 2,
  },
  {
    id: "trading",
    name: "Treasury & Trading",
    short: "TRADING",
    wave: 3,
    status: "gated",
    charter: "Paper desk only until every live gate passes",
    hue: 130,
    roles: ["Quant", "Risk Officer", "Paper Trader"],
    headcount: 3,
  },
  {
    id: "sales",
    name: "Sales & Support",
    short: "SALES",
    wave: 3,
    status: "planned",
    charter: "Inbound tickets and account management, once a product exists",
    hue: 220,
    roles: ["Support Agent", "CRM Analyst"],
    headcount: 2,
  },
];

/** Floor plate geometry (world units) — 1600 × 1020 office. */
const ROOMS: Record<string, [number, number, number, number]> = {
  exec: [556, 30, 488, 176],
  dev: [40, 240, 350, 234],
  rnd: [430, 240, 350, 234],
  hr: [820, 240, 350, 234],
  ops: [1210, 240, 350, 234],
  security: [40, 506, 350, 234],
  finance: [430, 506, 350, 234],
  qa: [820, 506, 350, 234],
  data: [1210, 506, 350, 234],
  marketing: [40, 772, 350, 234],
  legal: [430, 772, 350, 234],
  trading: [820, 772, 350, 234],
  sales: [1210, 772, 350, 234],
};

export const DEPARTMENTS: Department[] = DEPT_SPECS.map((s) => {
  const [x, y, w, h] = ROOMS[s.id];
  return {
    id: s.id,
    name: s.name,
    short: s.short,
    wave: s.wave,
    status: s.status,
    charter: s.charter,
    x,
    y,
    w,
    h,
    hue: s.hue,
  };
});

/* ------------------------------------------------------------------ *
 * Casting
 * ------------------------------------------------------------------ */

export const CODENAMES = [
  "Acheron",
  "Charon",
  "Cerberus",
  "Styx",
  "Lethe",
  "Morpheus",
  "Tartarus",
  "Nyx",
  "Erebus",
  "Hecate",
  "Thanatos",
  "Hypnos",
  "Persephone",
  "Zagreus",
  "Orpheus",
  "Mnemosyne",
  "Iris",
  "Kratos",
  "Atlas",
  "Selene",
  "Prometheus",
  "Calypso",
  "Circe",
  "Medusa",
  "Chiron",
  "Echo",
  "Pandora",
  "Tantalus",
  "Sisyphus",
  "Icarus",
  "Daedalus",
  "Ariadne",
  "Theseus",
  "Perseus",
  "Andromeda",
  "Cassandra",
  "Helios",
  "Eos",
];

/* ------------------------------------------------------------------ *
 * Brains, tiers and money
 * ------------------------------------------------------------------ */

export interface ModelSpec {
  id: string;
  label: string;
  brain: "teacher" | "specialist" | "own";
  inPerMTok: number;
  outPerMTok: number;
  cachePerMTok: number;
}

/** Editable price table — the real adapter ships the same shape from vaultd. */
export const MODELS: ModelSpec[] = [
  {
    id: "cc-opus",
    label: "teacher · opus",
    brain: "teacher",
    inPerMTok: 15,
    outPerMTok: 75,
    cachePerMTok: 1.5,
  },
  {
    id: "cc-sonnet",
    label: "teacher · sonnet",
    brain: "teacher",
    inPerMTok: 3,
    outPerMTok: 15,
    cachePerMTok: 0.3,
  },
  {
    id: "nexus-mistral-14b",
    label: "specialist · mistral 14B",
    brain: "specialist",
    inPerMTok: 0.12,
    outPerMTok: 0.32,
    cachePerMTok: 0.02,
  },
  {
    id: "nexus-qwen-7b",
    label: "own · qwen 7B",
    brain: "own",
    inPerMTok: 0.03,
    outPerMTok: 0.08,
    cachePerMTok: 0.01,
  },
];

export function modelFor(brain: "teacher" | "specialist" | "own", tier: Tier): ModelSpec {
  if (brain === "teacher") return MODELS[tier === "G3" ? 1 : 0];
  if (brain === "specialist") return MODELS[2];
  return MODELS[3];
}

/* ------------------------------------------------------------------ *
 * Work content
 * ------------------------------------------------------------------ */

export interface TicketTemplate {
  title: string;
  kind: TicketKind;
  steps: string[];
  tool: string;
  icon: string;
  usd: number;
}

export const TICKET_TEMPLATES: Record<string, TicketTemplate[]> = {
  exec: [
    {
      title: "Charter intake · Q4 site relaunch",
      kind: "task",
      steps: ["Parse goal", "Score risk class", "Draft charter"],
      tool: "PLAN",
      icon: "◎",
      usd: 0.42,
    },
    {
      title: "Route initiative to lead department",
      kind: "task",
      steps: ["Score depts", "Check capacity", "Emit routing"],
      tool: "PLAN",
      icon: "⇄",
      usd: 0.31,
    },
    {
      title: "Portfolio review · 6 goals",
      kind: "review",
      steps: ["Pull goal tree", "Flag slips", "Draft digest"],
      tool: "REVIEW",
      icon: "▤",
      usd: 0.28,
    },
  ],
  dev: [
    {
      title: "Implement ticket board filters",
      kind: "task",
      steps: ["Read board.tsx", "Add filter state", "Write tests"],
      tool: "EDIT",
      icon: "⌘",
      usd: 1.24,
    },
    {
      title: "Fix flaky lease renewal test",
      kind: "task",
      steps: ["Reproduce", "Bisect lease path", "Patch + rerun"],
      tool: "EDIT",
      icon: "⚒",
      usd: 0.86,
    },
    {
      title: "Review PR #218 · gateway tokens",
      kind: "review",
      steps: ["Diff review", "Check grant widening", "Request change"],
      tool: "REVIEW",
      icon: "◨",
      usd: 0.64,
    },
    {
      title: "Draft PR · snapshot API",
      kind: "task",
      steps: ["Scaffold route", "Typed schema", "Attach evidence"],
      tool: "EDIT",
      icon: "⌥",
      usd: 1.51,
    },
  ],
  rnd: [
    {
      title: "Evaluate Switchyard routing",
      kind: "task",
      steps: ["Read upstream", "Benchmark router", "Write dossier"],
      tool: "READ",
      icon: "⌕",
      usd: 0.58,
    },
    {
      title: "Citation check · ledger survey",
      kind: "review",
      steps: ["Resolve DOIs", "Verify claims", "Flag 2 links"],
      tool: "CHECK",
      icon: "✓",
      usd: 0.22,
    },
    {
      title: "PoC · reversible context compress",
      kind: "task",
      steps: ["Design harness", "Run 40 sessions", "Record ratio"],
      tool: "EXEC",
      icon: "⌬",
      usd: 0.77,
    },
  ],
  hr: [
    {
      title: "Distil skill · lease renewal",
      kind: "task",
      steps: ["Cluster traces", "Extract lesson", "Draft SKILL.md"],
      tool: "PLAN",
      icon: "✦",
      usd: 0.36,
    },
    {
      title: "Regression eval · G1 batch",
      kind: "review",
      steps: ["Load held-out", "Run judge", "Compare 5 pts"],
      tool: "EXEC",
      icon: "◎",
      usd: 0.44,
    },
    {
      title: "Staffing request · QA cell",
      kind: "staffing",
      steps: ["Read catalog", "Check grants", "Instantiate seats"],
      tool: "PLAN",
      icon: "✚",
      usd: 0.18,
    },
  ],
  ops: [
    {
      title: "Nightly release · v0.4.2",
      kind: "task",
      steps: ["Build artifacts", "Stage canary", "Hold for approval"],
      tool: "EXEC",
      icon: "▲",
      usd: 0.92,
    },
    {
      title: "Cloud hygiene sweep",
      kind: "task",
      steps: ["List resources", "Find orphans", "Draft resize"],
      tool: "READ",
      icon: "☁",
      usd: 0.41,
    },
  ],
  security: [
    {
      title: "Scan dependency graph",
      kind: "task",
      steps: ["Fetch SBOM", "Match CVEs", "Rank exploits"],
      tool: "EXEC",
      icon: "⚿",
      usd: 0.71,
    },
    {
      title: "Injection suite · 50 cases",
      kind: "review",
      steps: ["Seed corpus", "Run taint pass", "Report 0 leaks"],
      tool: "CHECK",
      icon: "⚠",
      usd: 0.55,
    },
  ],
  finance: [
    {
      title: "Monthly close pack · draft",
      kind: "task",
      steps: ["Reconcile ledger", "Draft entries", "Queue for CEO"],
      tool: "PLAN",
      icon: "$",
      usd: 0.48,
    },
    {
      title: "Weekly cloud + AI spend review",
      kind: "review",
      steps: ["Pull burn", "Compare caps", "Flag +18%"],
      tool: "READ",
      icon: "%",
      usd: 0.33,
    },
  ],
  qa: [
    {
      title: "Audit-chain verification",
      kind: "task",
      steps: ["Read 4,812 blocks", "Recompute hashes", "Attest OK"],
      tool: "CHECK",
      icon: "⛓",
      usd: 0.12,
    },
    {
      title: "Re-run eval board · dev pack",
      kind: "review",
      steps: ["Load suite", "Run 96 cases", "Diff baseline"],
      tool: "EXEC",
      icon: "◎",
      usd: 0.39,
    },
  ],
  data: [
    {
      title: "Refresh ticket throughput mart",
      kind: "task",
      steps: ["Read events", "Aggregate daily", "Publish mart"],
      tool: "EXEC",
      icon: "▦",
      usd: 0.27,
    },
    {
      title: "Data-quality · null assignees",
      kind: "review",
      steps: ["Scan tickets", "Quantify nulls", "Open fix ticket"],
      tool: "CHECK",
      icon: "◇",
      usd: 0.19,
    },
  ],
  marketing: [
    {
      title: "Draft launch post · batch 3",
      kind: "task",
      steps: ["Pull positioning", "Draft 3 posts", "Queue approval"],
      tool: "EDIT",
      icon: "✎",
      usd: 0.34,
    },
    {
      title: "Social listening digest",
      kind: "task",
      steps: ["Collect mentions", "Cluster topics", "Summarise"],
      tool: "READ",
      icon: "◔",
      usd: 0.21,
    },
  ],
  legal: [
    {
      title: "Provider-terms review · teacher B",
      kind: "review",
      steps: ["Read terms", "Map restrictions", "Verdict: record only"],
      tool: "READ",
      icon: "§",
      usd: 0.29,
    },
    {
      title: "Consent policy check · campaign",
      kind: "review",
      steps: ["Inspect list", "Check opt-in", "Veto send"],
      tool: "CHECK",
      icon: "⚖",
      usd: 0.16,
    },
  ],
  trading: [
    {
      title: "Pre-market desk research",
      kind: "task",
      steps: ["Pull filings", "Score signals", "Write desk note"],
      tool: "READ",
      icon: "◭",
      usd: 0.62,
    },
    {
      title: "Paper execution · risk gate",
      kind: "review",
      steps: ["Size position", "Check limits", "Fill paper"],
      tool: "EXEC",
      icon: "◇",
      usd: 0.47,
    },
  ],
  sales: [
    {
      title: "Triage inbound · 12 tickets",
      kind: "task",
      steps: ["Classify", "Draft replies", "Route bugs"],
      tool: "PLAN",
      icon: "✉",
      usd: 0.24,
    },
  ],
};

export const GOAL_SEEDS = [
  {
    title: "Ship the agent console v1",
    charter:
      "A CEO-facing control plane that shows every agent run, cost and approval in real time.",
    lead: "dev",
    priority: 0 as const,
    budget: 8400,
    progress: 0.62,
  },
  {
    title: "Prove the learning loop on lint fixes",
    charter: "Graduate four narrow task types to G2 with measurable cost savings.",
    lead: "hr",
    priority: 1 as const,
    budget: 5200,
    progress: 0.41,
  },
  {
    title: "Harden the trust kernel for audit",
    charter: "Zero secret leaks across 25 scenarios; 100% receipted external writes.",
    lead: "security",
    priority: 0 as const,
    budget: 6100,
    progress: 0.78,
  },
  {
    title: "Balanced close pack · November",
    charter: "Ledger reconciled, invoices drafted, spend variance under 4%.",
    lead: "finance",
    priority: 1 as const,
    budget: 2400,
    progress: 0.33,
  },
  {
    title: "Paper desk forward test",
    charter: "Thirty clean paper days with a risk gate that never widens.",
    lead: "trading",
    priority: 2 as const,
    budget: 3100,
    progress: 0.19,
  },
  {
    title: "Launch narrative and channel policy",
    charter: "Positioning, three launch posts, and a signed channel policy.",
    lead: "marketing",
    priority: 2 as const,
    budget: 1800,
    progress: 0.07,
  },
];

export const APPROVAL_TEMPLATES: Array<{
  kind: ApprovalKind;
  reserved: ReservedClass;
  subject: string;
  detail: string;
  usd?: number;
  risk: "low" | "medium" | "high";
}> = [
  {
    kind: "money",
    reserved: "money",
    subject: "Cloud GPU burst · 8× L40S",
    detail: "Training pack requests 6 h of GPU for LoRA run 12b. Envelope: R&D compute.",
    usd: 412.8,
    risk: "high",
  },
  {
    kind: "deploy",
    reserved: "deploy",
    subject: "Production deploy · gateway 0.4.2",
    detail: "Release lead staged canary 2/3. Requires receipt for production write.",
    risk: "high",
  },
  {
    kind: "credential",
    reserved: "credential",
    subject: "Rotate Stripe read key",
    detail: "Spend auditor requested a narrower key. Rotation invalidates 3 seats.",
    risk: "medium",
  },
  {
    kind: "publish",
    reserved: "publish",
    subject: "Publish launch post · batch 3",
    detail: "Channel policy not signed. Post goes out in the company name.",
    risk: "medium",
  },
  {
    kind: "trade",
    reserved: "trade",
    subject: "Paper → live limit raise",
    detail: "Risk officer requests +2% position limit. Paper clock day 17 of 30.",
    usd: 0,
    risk: "high",
  },
  {
    kind: "money",
    reserved: "money",
    subject: "Ad spend · Nov retargeting",
    detail: "Campaign manager drafted a 7-day retargeting budget. Finance cannot execute.",
    usd: 1240,
    risk: "medium",
  },
  {
    kind: "destructive",
    reserved: "destructive",
    subject: "Drop staging table · events_old",
    detail: "Data steward proposed deletion of 1.2M stale rows. Irreversible.",
    risk: "medium",
  },
];

interface TaskTypeSeed {
  id: string;
  label: string;
  deptId: string;
  level: 0 | 1 | 2 | 3;
  shadow: number;
  pass: number;
  assisted: number;
}

export const TASK_TYPE_SEEDS: TaskTypeSeed[] = [
  {
    id: "lint",
    label: "Lint + format fixes",
    deptId: "dev",
    level: 3,
    shadow: 148,
    pass: 0.97,
    assisted: 240,
  },
  {
    id: "deps",
    label: "Dependency bumps",
    deptId: "dev",
    level: 2,
    shadow: 96,
    pass: 0.93,
    assisted: 130,
  },
  {
    id: "unit-tests",
    label: "Unit-test scaffolding",
    deptId: "dev",
    level: 2,
    shadow: 88,
    pass: 0.9,
    assisted: 112,
  },
  {
    id: "report",
    label: "Weekly ops report",
    deptId: "ops",
    level: 2,
    shadow: 61,
    pass: 0.91,
    assisted: 74,
  },
  {
    id: "triage",
    label: "Backlog triage",
    deptId: "dev",
    level: 1,
    shadow: 44,
    pass: 0.86,
    assisted: 51,
  },
  {
    id: "cve",
    label: "CVE match + patch plan",
    deptId: "security",
    level: 1,
    shadow: 38,
    pass: 0.84,
    assisted: 42,
  },
  {
    id: "invoice",
    label: "Invoice intake as drafts",
    deptId: "finance",
    level: 1,
    shadow: 27,
    pass: 0.82,
    assisted: 31,
  },
  {
    id: "citations",
    label: "Citation verification",
    deptId: "rnd",
    level: 1,
    shadow: 31,
    pass: 0.88,
    assisted: 29,
  },
  {
    id: "pr-review",
    label: "PR review assistant",
    deptId: "dev",
    level: 0,
    shadow: 12,
    pass: 0.71,
    assisted: 9,
  },
  {
    id: "desk-note",
    label: "Pre-market desk note",
    deptId: "trading",
    level: 0,
    shadow: 6,
    pass: 0.64,
    assisted: 4,
  },
  {
    id: "copy",
    label: "Marketing copy",
    deptId: "marketing",
    level: 0,
    shadow: 4,
    pass: 0.58,
    assisted: 2,
  },
  {
    id: "policy",
    label: "Policy gap analysis",
    deptId: "legal",
    level: 0,
    shadow: 3,
    pass: 0.61,
    assisted: 1,
  },
];

export const SKILL_POOL = [
  "lease-renewal",
  "tdd-loop",
  "evidence-gate",
  "sbom-scan",
  "ledger-recon",
  "context-compress",
  "skill-distil",
  "risk-gate",
  "opt-in-check",
  "citation-resolve",
  "pr-triage",
  "canary-hold",
  "taint-split",
  "budget-reserve",
  "handoff-brief",
];
