import fs from "fs";
import express from "express";
import { v4 as uuidv4 } from "uuid";

import { PrinterEngine } from "./core/printerEngine.js";
import { startTCPServer }  from "./core/tcpServer.js";
import { startIPPServer }  from "./core/ippServer.js";
import { startDiscovery }  from "./core/discovery.js";
import { JOB_STATE_NAME }  from "./core/printerEngine.js";

// ─────────────────────────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────────────────────────
const config = JSON.parse(fs.readFileSync("./config/printer.json"));
fs.mkdirSync(config.saveDirectory, { recursive: true });

// Central simulation engine — all state lives here
const engine = new PrinterEngine(config);

// Start protocol servers (both delegate job submission to the engine)
startTCPServer(config, engine);
startIPPServer(config, engine);

if (config.discovery) {
  startDiscovery(config);
}

// ─────────────────────────────────────────────────────────────────
// REST + SSE API
// ─────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json());

// ── Status ──────────────────────────────────────────────────────
app.get("/status", (req, res) => {
  const s = engine.getStatus();
  res.json({
    printer:        config.printerName,
    state:          s.stateName,
    stateReason:    s.stateReason,
    busy:           s.busy,
    error:          s.error || null,
    inkLevel:       Math.round(s.inkLevel),
    hasPaper:       s.hasPaper,
    queueLength:    s.queueLength,
    totalCompleted: s.totalPagesCompleted,
    activeJobId:    s.activeJob?.id || null
  });
});

// ── Jobs ─────────────────────────────────────────────────────────
app.get("/jobs", (req, res) => {
  let jobs = engine.getAllJobs();

  const { state } = req.query;
  if (state) {
    const nameToCode = Object.fromEntries(
      Object.entries(JOB_STATE_NAME).map(([k, v]) => [v, parseInt(k)])
    );
    const stateNum = nameToCode[state] ?? parseInt(state, 10);
    if (!isNaN(stateNum)) {
      jobs = jobs.filter(j => j.state === stateNum);
    }
  }

  res.json(jobs.map(jobSummary));
});

app.get("/jobs/:id", (req, res) => {
  const job = engine.getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  res.json(jobDetail(job));
});

app.delete("/jobs/:id", (req, res) => {
  const result = engine.cancelJob(req.params.id);
  if (!result.success) return res.status(409).json({ error: result.reason });
  res.json({ message: "Job canceled", jobId: req.params.id });
});

app.post("/jobs/:id/retry", (req, res) => {
  const result = engine.retryJob(req.params.id);
  if (!result.success) return res.status(409).json({ error: result.reason });
  res.json({ message: "Queued for retry", job: jobSummary(engine.getJob(req.params.id)) });
});

// ── Queue ────────────────────────────────────────────────────────
app.get("/queue", (req, res) => {
  res.json(engine.getQueue().map(jobSummary));
});

// ── Printer control ──────────────────────────────────────────────
app.post("/printer/clear-error", (req, res) => {
  const result = engine.clearError();
  if (!result.success) return res.status(409).json({ error: result.reason });
  res.json({ message: "Error cleared, printer resuming" });
});

app.post("/printer/reload-paper", (req, res) => {
  engine.hasPaper = true;
  engine.clearError();
  res.json({ message: "Paper loaded", hasPaper: true });
});

app.post("/printer/replace-ink", (req, res) => {
  engine.inkLevel = 100;
  engine.clearError();
  res.json({ message: "Ink replaced", inkLevel: 100 });
});

// ── Test job ─────────────────────────────────────────────────────
app.post("/test-job", (req, res) => {
  const { name, pages } = req.body || {};
  const jobId = uuidv4();
  const job = engine.submitJob({
    jobId,
    jobName:  name || `Test-${jobId.slice(0, 6)}`,
    fileSize: (pages || 2) * 51200,
    filePath: null,
    format:   "application/pdf"
  });
  res.json({ message: "Test job submitted", job: jobSummary(job) });
});

// ── SSE live events ──────────────────────────────────────────────
app.get("/events", (req, res) => {
  res.setHeader("Content-Type",  "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection",    "keep-alive");
  res.flushHeaders();

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // Snapshot on connect
  send("connected", {
    status: engine.getStatus(),
    queue:  engine.getQueue().map(jobSummary)
  });

  const handlers = {
    "job:submitted":      job => send("job:submitted",    jobSummary(job)),
    "job:started":        job => send("job:started",      jobSummary(job)),
    "job:progress":       ({ job, page, totalPages }) =>
      send("job:progress", { jobId: job.id, page, totalPages, progress: job.progress }),
    "job:completed":      job => send("job:completed",    jobSummary(job)),
    "job:canceled":       job => send("job:canceled",     jobSummary(job)),
    "job:error":          ({ job, error }) => send("job:error", { job: jobSummary(job), error }),
    "job:retried":        job => send("job:retried",      jobSummary(job)),
    "printer:idle":       ()  => send("printer:idle",     engine.getStatus()),
    "printer:error":      err => send("printer:error",    err),
    "printer:error-cleared": err => send("printer:error-cleared", err)
  };

  for (const [ev, fn] of Object.entries(handlers)) engine.on(ev, fn);

  const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 15000);

  req.on("close", () => {
    clearInterval(heartbeat);
    for (const [ev, fn] of Object.entries(handlers)) engine.off(ev, fn);
  });
});

// ─────────────────────────────────────────────────────────────────
// Start API
// ─────────────────────────────────────────────────────────────────
app.listen(3000, "0.0.0.0", () => {
  console.log("[API] REST + SSE server on :3000");
  console.log("[API] Endpoints:");
  console.log("  GET  /status               — printer status");
  console.log("  GET  /jobs                 — all jobs (?state=pending|processing|completed|aborted)");
  console.log("  GET  /jobs/:id             — job detail + history");
  console.log("  DELETE /jobs/:id           — cancel job");
  console.log("  POST /jobs/:id/retry       — retry failed job");
  console.log("  GET  /queue               — pending queue");
  console.log("  POST /test-job             — submit synthetic job {name, pages}");
  console.log("  POST /printer/clear-error  — clear blocking error");
  console.log("  POST /printer/reload-paper — simulate paper reload");
  console.log("  POST /printer/replace-ink  — simulate ink replacement");
  console.log("  GET  /events               — SSE live stream");
});

// ─────────────────────────────────────────────────────────────────
// Serializers
// ─────────────────────────────────────────────────────────────────
function jobSummary(job) {
  return {
    id:             job.id,
    name:           job.name,
    state:          JOB_STATE_NAME[job.state] || job.state,
    stateCode:      job.state,
    progress:       job.progress,
    pagesCompleted: job.pagesCompleted,
    pagesEstimated: job.pagesEstimated,
    submittedAt:    job.submittedAt,
    startedAt:      job.startedAt,
    finishedAt:     job.finishedAt,
    retryCount:     job.retryCount,
    error:          job.error || null
  };
}

function jobDetail(job) {
  return {
    ...jobSummary(job),
    format:     job.format,
    fileSize:   job.fileSize,
    history:    job.history,
    retryLimit: job.retryLimit
  };
}