import { EventEmitter } from "events";
import fs from "fs";
import path from "path";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────
export const JOB_STATE = {
  PENDING:    3,  // IPP job-state: pending
  PROCESSING: 5,  // IPP job-state: processing
  COMPLETED:  9,  // IPP job-state: completed
  CANCELED:   7,  // IPP job-state: canceled
  ABORTED:    8   // IPP job-state: aborted (error)
};

export const JOB_STATE_NAME = {
  3: "pending",
  5: "processing",
  9: "completed",
  7: "canceled",
  8: "aborted"
};

export const PRINTER_STATE = {
  IDLE:       3,  // IPP printer-state: idle
  PROCESSING: 4,  // IPP printer-state: processing
  STOPPED:    5   // IPP printer-state: stopped
};

const ERROR_SCENARIOS = [
  { code: "paper-jam",         message: "Paper jam detected — clear jam tray and retry", retriable: true },
  { code: "out-of-paper",      message: "Paper tray empty — load paper and retry",       retriable: true },
  { code: "low-ink",           message: "Ink critically low — replace cartridge soon",   retriable: false },
  { code: "offline",           message: "Printer went offline unexpectedly",             retriable: true },
  { code: "connection-lost",   message: "Connection to printer lost mid-job",            retriable: true },
  { code: "corrupt-data",      message: "Print data corrupted or unsupported format",    retriable: false },
  { code: "overheating",       message: "Printer overheating — cooling down before next job", retriable: true }
];

// ─────────────────────────────────────────────
// PrinterEngine — the deterministic simulation core
// ─────────────────────────────────────────────
export class PrinterEngine extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;

    /** @type {Map<string, Job>} */
    this.jobs = new Map();

    /** @type {string[]} Queue of job IDs waiting to print */
    this.queue = [];

    /** @type {boolean} Whether a job is actively printing */
    this.busy = false;

    /** @type {Object|null} Current active error blocking the printer */
    this.printerError = null;

    /** @type {number} IPP printer-state */
    this.printerState = PRINTER_STATE.IDLE;

    /** @type {string} Human-readable printer state reason */
    this.printerStateReason = "none";

    /** @type {number} Total pages printed this session */
    this.totalPagesCompleted = 0;

    /** @type {number} Ink level 0-100 */
    this.inkLevel = 85;

    /** @type {boolean} Paper loaded */
    this.hasPaper = true;

    this._processLoop();
  }

  // ─────────────────────────────────────────────
  // Public API
  // ─────────────────────────────────────────────

  /**
   * Submit a new print job. Returns job object immediately (pending).
   */
  submitJob({ jobId, jobName, fileSize, filePath, format, retryCount = 0 }) {
    const job = {
      id: jobId,
      name: jobName || `Job-${jobId.slice(0, 6)}`,
      fileSize: fileSize || 0,
      filePath,
      format: format || "application/octet-stream",
      state: JOB_STATE.PENDING,
      retryCount,
      retryLimit: this.config.retryLimit || 3,
      pagesEstimated: this._estimatePages(fileSize),
      pagesCompleted: 0,
      progress: 0,
      submittedAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      error: null,
      history: [{ state: "pending", at: Date.now() }]
    };

    this.jobs.set(jobId, job);
    this.queue.push(jobId);

    this.emit("job:submitted", job);
    this._log(`Job submitted: ${job.name} (${job.id})`);

    return job;
  }

  /**
   * Cancel a job. Works on pending or processing jobs.
   */
  cancelJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return { success: false, reason: "not-found" };

    if (job.state === JOB_STATE.COMPLETED || job.state === JOB_STATE.CANCELED) {
      return { success: false, reason: "already-finished" };
    }

    // Remove from queue if pending
    const qIdx = this.queue.indexOf(jobId);
    if (qIdx !== -1) this.queue.splice(qIdx, 1);

    this._setJobState(job, JOB_STATE.CANCELED, "User canceled");

    // If this was actively printing, release the printer
    if (this.busy && this._activeJobId === jobId) {
      this._activeJobId = null;
      this.busy = false;
      this._setPrinterIdle();
    }

    this.emit("job:canceled", job);
    this._log(`Job canceled: ${job.name}`);
    return { success: true };
  }

  /**
   * Retry a failed/aborted job.
   */
  retryJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return { success: false, reason: "not-found" };

    if (job.state !== JOB_STATE.ABORTED && job.state !== JOB_STATE.CANCELED) {
      return { success: false, reason: "job-not-failed" };
    }

    if (job.retryCount >= job.retryLimit) {
      return { success: false, reason: "retry-limit-reached" };
    }

    // Clone as a fresh pending job
    job.retryCount++;
    job.state = JOB_STATE.PENDING;
    job.error = null;
    job.pagesCompleted = 0;
    job.progress = 0;
    job.startedAt = null;
    job.finishedAt = null;
    job.history.push({ state: "pending", at: Date.now(), note: `retry #${job.retryCount}` });

    this.queue.push(jobId);

    this.emit("job:retried", job);
    this._log(`Job queued for retry #${job.retryCount}: ${job.name}`);
    return { success: true };
  }

  /**
   * Get a job by ID.
   */
  getJob(jobId) {
    return this.jobs.get(jobId) || null;
  }

  /**
   * Get all jobs (most recent first).
   */
  getAllJobs() {
    return Array.from(this.jobs.values()).sort((a, b) => b.submittedAt - a.submittedAt);
  }

  /**
   * Get queue snapshot.
   */
  getQueue() {
    return this.queue.map(id => this.jobs.get(id)).filter(Boolean);
  }

  /**
   * Get full printer status snapshot.
   */
  getStatus() {
    return {
      state: this.printerState,
      stateName: this.printerState === PRINTER_STATE.IDLE       ? "idle"
                : this.printerState === PRINTER_STATE.PROCESSING ? "processing"
                : "stopped",
      stateReason: this.printerStateReason,
      busy: this.busy,
      error: this.printerError,
      inkLevel: this.inkLevel,
      hasPaper: this.hasPaper,
      queueLength: this.queue.length,
      totalPagesCompleted: this.totalPagesCompleted,
      activeJob: this._activeJobId
        ? this.jobs.get(this._activeJobId) || null
        : null
    };
  }

  /**
   * Acknowledge and clear the current printer error to allow processing to resume.
   */
  clearError() {
    if (!this.printerError) return { success: false, reason: "no-error" };
    const prev = this.printerError;
    this.printerError = null;
    this.printerState = PRINTER_STATE.IDLE;
    this.printerStateReason = "none";
    this.emit("printer:error-cleared", prev);
    this._log(`Error cleared: ${prev.code}`);
    return { success: true };
  }

  // ─────────────────────────────────────────────
  // Internal processing loop
  // ─────────────────────────────────────────────

  _processLoop() {
    setInterval(() => {
      if (!this.busy && this.queue.length > 0 && !this.printerError) {
        this._startNextJob();
      }
    }, 250);
  }

  async _startNextJob() {
    const jobId = this.queue.shift();
    if (!jobId) return;

    const job = this.jobs.get(jobId);
    if (!job || job.state === JOB_STATE.CANCELED) {
      return; // skip if already canceled
    }

    this.busy = true;
    this._activeJobId = jobId;
    this.printerState = PRINTER_STATE.PROCESSING;
    this.printerStateReason = "printing";

    this._setJobState(job, JOB_STATE.PROCESSING, null);
    job.startedAt = Date.now();
    this.emit("job:started", job);
    this._log(`Printing: ${job.name} (~${job.pagesEstimated} pages)`);

    await this._simulatePrinting(job);
  }

  async _simulatePrinting(job) {
    const totalPages = job.pagesEstimated || 1;
    const msPerPage = 1000 / (this.config.printSpeedPagesPerSecond || 0.5);

    for (let page = 1; page <= totalPages; page++) {
      // Check for cancellation mid-job
      if (job.state === JOB_STATE.CANCELED) {
        this._releasePrinter();
        return;
      }

      await this._sleep(msPerPage);

      // Probabilistic error injection (per page)
      if (this.config.simulateErrors && Math.random() < (this.config.errorProbability || 0.05)) {
        const err = ERROR_SCENARIOS[Math.floor(Math.random() * ERROR_SCENARIOS.length)];
        this._handlePrintError(job, err);
        return;
      }

      // Simulate ink depletion
      this.inkLevel = Math.max(0, this.inkLevel - (0.3 / totalPages));
      if (this.inkLevel < 10) {
        const inkErr = ERROR_SCENARIOS.find(e => e.code === "low-ink");
        this._handlePrintError(job, inkErr);
        return;
      }

      // Page completed
      job.pagesCompleted = page;
      job.progress = Math.round((page / totalPages) * 100);
      this.totalPagesCompleted++;
      this.emit("job:progress", { job, page, totalPages });
    }

    // ── Job completed successfully ──
    job.finishedAt = Date.now();
    job.progress = 100;
    this._setJobState(job, JOB_STATE.COMPLETED, null);
    this.emit("job:completed", job);
    this._log(`Completed: ${job.name} (${job.pagesCompleted} pages in ${((job.finishedAt - job.startedAt) / 1000).toFixed(1)}s)`);

    this._releasePrinter();
  }

  _handlePrintError(job, errScenario) {
    job.error = errScenario;
    job.finishedAt = Date.now();

    this._setJobState(job, JOB_STATE.ABORTED, errScenario.message);
    this.emit("job:error", { job, error: errScenario });
    this._log(`Error on job ${job.name}: ${errScenario.message}`);

    // Printer-level error if non-retriable or severe
    if (!errScenario.retriable || errScenario.code === "offline" || errScenario.code === "overheating") {
      this.printerError = errScenario;
      this.printerState = PRINTER_STATE.STOPPED;
      this.printerStateReason = errScenario.code;
      this.emit("printer:error", errScenario);
      this._log(`Printer stopped: ${errScenario.code}`);
    }

    this._releasePrinter();
  }

  _releasePrinter() {
    this.busy = false;
    this._activeJobId = null;
    if (!this.printerError) {
      this._setPrinterIdle();
    }
  }

  _setPrinterIdle() {
    this.printerState = PRINTER_STATE.IDLE;
    this.printerStateReason = "none";
    this.emit("printer:idle");
  }

  _setJobState(job, state, reason) {
    job.state = state;
    const entry = { state: JOB_STATE_NAME[state] || state, at: Date.now() };
    if (reason) entry.reason = reason;
    job.history.push(entry);
    this.emit("job:state-change", { job, state, reason });
  }

  // ─────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────

  _estimatePages(fileSize) {
    if (!fileSize || fileSize < 1000) return 1;
    // Rough: 50KB per page for typical mixed content
    return Math.max(1, Math.round(fileSize / 51200));
  }

  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  _log(msg) {
    console.log(`[PrinterEngine] ${new Date().toISOString()} — ${msg}`);
  }
}
