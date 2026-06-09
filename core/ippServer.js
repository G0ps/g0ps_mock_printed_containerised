import http from "http";
import ipp from "ipp";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { JOB_STATE, PRINTER_STATE } from "./printerEngine.js";

const OPS = {
  0x0002: "Print-Job",
  0x0004: "Validate-Job",
  0x0005: "Get-Jobs",
  0x0009: "Get-Job-Attributes",
  0x000A: "Cancel-Job",
  0x000B: "Get-Printer-Attributes"
};

// Map IPP job-state integer → IPP keyword string expected by some clients
const JOB_STATE_KW = {
  3: "pending",
  5: "processing",
  7: "canceled",
  8: "aborted",
  9: "completed"
};

export function startIPPServer(config, engine) {

  const server = http.createServer((req, res) => {

    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));

    req.on("end", () => {
      try {
        const buffer = Buffer.concat(chunks);

        if (!buffer || buffer.length < 8) {
          res.writeHead(200, { "Content-Type": "text/plain" });
          return res.end("OK");
        }

        const request = ipp.parse(buffer);
        const opName = request.operation || OPS[request["operation-id"]] || null;

        console.log(`\n[IPP] ${opName || "unknown"} (id=${request.id})`);

        let response;

        if (!opName) {
          response = _ok(request, {});
          res.writeHead(200, { "Content-Type": "application/ipp" });
          return res.end(response);
        }

        fs.mkdirSync(config.saveDirectory, { recursive: true });

        switch (opName) {

          // ─────────────────────────────────────────
          // Printer Attributes — reports live state
          // ─────────────────────────────────────────
          case "Get-Printer-Attributes": {
            const status = engine.getStatus();
            const queueLen = engine.getQueue().length;

            const ippPrinterState = status.state;
            let stateReasons = [];
            if (status.error)          stateReasons.push(status.error.code);
            if (status.inkLevel < 10)  stateReasons.push("marker-supply-low-warning");
            if (!status.hasPaper)      stateReasons.push("media-empty-error");
            if (stateReasons.length === 0) stateReasons = ["none"];

            response = ipp.serialize({
              version: request.version,
              statusCode: "successful-ok",
              id: request.id,
              "operation-attributes-tag": {
                "attributes-charset": "utf-8",
                "attributes-natural-language": "en-us"
              },
              "printer-attributes-tag": {
                "printer-uri-supported":    `http://${config.host}:${config.ippPort}/ipp/print`,
                "printer-name":             config.printerName,
                "printer-info":             "printIt Virtual Printer",
                "printer-location":         "Docker Emulator",
                "printer-state":            ippPrinterState,
                "printer-state-reasons":    stateReasons,
                "printer-is-accepting-jobs": !status.error && status.hasPaper,
                "queued-job-count":         queueLen,
                "document-format-supported": [
                  "application/pdf",
                  "application/postscript",
                  "application/octet-stream"
                ],
                "ipp-versions-supported": ["1.0", "1.1"],
                "operations-supported": [0x0002, 0x0004, 0x0005, 0x0009, 0x000A, 0x000B]
              }
            });
            break;
          }

          // ─────────────────────────────────────────
          // Validate Job
          // ─────────────────────────────────────────
          case "Validate-Job": {
            const status = engine.getStatus();
            if (status.error) {
              response = _error(request, "server-error-service-unavailable");
            } else {
              response = _ok(request, {});
            }
            break;
          }

          // ─────────────────────────────────────────
          // Get Jobs — returns all tracked jobs
          // ─────────────────────────────────────────
          case "Get-Jobs": {
            const jobs = engine.getAllJobs();

            if (jobs.length === 0) {
              response = _ok(request, { "job-attributes-tag": {} });
              break;
            }

            // IPP requires each job as a separate attributes group
            const jobAttrs = jobs.map(j => ({
              "job-id":    j.id,
              "job-uri":   `http://${config.host}:${config.ippPort}/jobs/${j.id}`,
              "job-state": j.state,
              "job-name":  j.name
            }));

            response = ipp.serialize({
              version: request.version,
              statusCode: "successful-ok",
              id: request.id,
              "operation-attributes-tag": {
                "attributes-charset": "utf-8",
                "attributes-natural-language": "en-us"
              },
              "job-attributes-tag": jobAttrs[0]
            });
            break;
          }

          // ─────────────────────────────────────────
          // Get Job Attributes
          // ─────────────────────────────────────────
          case "Get-Job-Attributes": {
            const opAttrs = request["operation-attributes-tag"] || {};
            const jobId   = opAttrs["job-uri"]
              ? opAttrs["job-uri"].split("/").pop()
              : String(opAttrs["job-id"] || "");

            const job = engine.getJob(jobId);
            if (!job) {
              response = _error(request, "client-error-not-found");
              break;
            }

            response = ipp.serialize({
              version: request.version,
              statusCode: "successful-ok",
              id: request.id,
              "operation-attributes-tag": {
                "attributes-charset": "utf-8",
                "attributes-natural-language": "en-us"
              },
              "job-attributes-tag": {
                "job-id":       job.id,
                "job-uri":      `http://${config.host}:${config.ippPort}/jobs/${job.id}`,
                "job-state":    job.state,
                "job-name":     job.name,
                "job-state-reasons": job.error
                  ? `job-aborted-by-system:${job.error.code}`
                  : JOB_STATE_KW[job.state] || "none"
              }
            });
            break;
          }

          // ─────────────────────────────────────────
          // Cancel Job
          // ─────────────────────────────────────────
          case "Cancel-Job": {
            const opAttrs = request["operation-attributes-tag"] || {};
            const jobId   = opAttrs["job-uri"]
              ? opAttrs["job-uri"].split("/").pop()
              : String(opAttrs["job-id"] || "");

            const result = engine.cancelJob(jobId);
            if (result.success) {
              response = _ok(request, {});
            } else {
              response = _error(request, "client-error-not-found");
            }
            break;
          }

          // ─────────────────────────────────────────
          // Print Job — core submission path
          // ─────────────────────────────────────────
          case "Print-Job": {
            const status = engine.getStatus();
            if (status.error && !status.error.retriable) {
              response = _error(request, "server-error-service-unavailable");
              break;
            }

            const jobId    = uuidv4();
            const filePath = path.join(config.saveDirectory, `${jobId}.prn`);

            fs.writeFileSync(filePath, buffer);

            const opAttrs  = request["operation-attributes-tag"] || {};
            const jobName  = opAttrs["job-name"] || `Job-${jobId.slice(0, 6)}`;
            const format   = opAttrs["document-format"] || "application/octet-stream";

            const job = engine.submitJob({
              jobId,
              jobName,
              fileSize: buffer.length,
              filePath,
              format
            });

            console.log(`[IPP] Print-Job accepted: ${jobId} (${buffer.length}b)`);

            response = ipp.serialize({
              version: request.version,
              statusCode: "successful-ok",
              id: request.id,
              "operation-attributes-tag": {
                "attributes-charset": "utf-8",
                "attributes-natural-language": "en-us"
              },
              "job-attributes-tag": {
                "job-id":    job.id,
                "job-uri":  `http://${config.host}:${config.ippPort}/jobs/${job.id}`,
                "job-state": job.state
              }
            });
            break;
          }

          // ─────────────────────────────────────────
          // Default / unknown
          // ─────────────────────────────────────────
          default:
            console.log(`[IPP] Unhandled operation: ${opName}`);
            response = _ok(request, {});
            break;
        }

        res.writeHead(200, { "Content-Type": "application/ipp" });
        res.end(response);

      } catch (err) {
        console.error("[IPP] Parse error:", err.message);
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("IPP ERROR HANDLED");
      }
    });
  });

  server.listen(config.ippPort, "0.0.0.0", () => {
    console.log(`[IPP] Server listening on :${config.ippPort}`);
  });

  return server;
}

// ─────────────────────────────────────────────
// IPP response helpers
// ─────────────────────────────────────────────

function _ok(request, extra) {
  return ipp.serialize({
    version: request.version,
    statusCode: "successful-ok",
    id: request.id,
    "operation-attributes-tag": {
      "attributes-charset": "utf-8",
      "attributes-natural-language": "en-us"
    },
    ...extra
  });
}

function _error(request, statusCode) {
  return ipp.serialize({
    version: request.version,
    statusCode,
    id: request.id,
    "operation-attributes-tag": {
      "attributes-charset": "utf-8",
      "attributes-natural-language": "en-us"
    }
  });
}