import http from "http";
import ipp from "ipp";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";

export function startIPPServer(config) {

    const OPS = {
        0x0002: "Print-Job",
        0x0004: "Validate-Job",
        0x0009: "Get-Job-Attributes",
        0x000B: "Get-Printer-Attributes",
        0x000A: "Cancel-Job",
        0x0005: "Get-Jobs"
    };

    const server = http.createServer((req, res) => {

        const chunks = [];

        req.on("data", chunk => chunks.push(chunk));

        req.on("end", () => {

            try {

                const buffer = Buffer.concat(chunks);

                // -----------------------------------------
                // Ignore invalid/non-IPP requests
                // -----------------------------------------
                if (!buffer || buffer.length < 8) {
                    res.writeHead(200, { "Content-Type": "text/plain" });
                    return res.end("OK");
                }

                const request = ipp.parse(buffer);

                const opName =
                    request.operation ||
                    OPS[request["operation-id"]] ||
                    null;

                console.log("\n====================");
                console.log("IPP REQUEST");
                console.log("====================");
                console.log("Operation:", opName);
                console.log(JSON.stringify(request, null, 2));

                let response;

                // -----------------------------------------
                // UNKNOWN OPERATION SAFE RESPONSE
                // -----------------------------------------
                if (!opName) {

                    response = ipp.serialize({
                        version: request.version || "1.1",
                        statusCode: "successful-ok",
                        id: request.id || 0,

                        "operation-attributes-tag": {
                            "attributes-charset": "utf-8",
                            "attributes-natural-language": "en-us"
                        }
                    });

                    res.writeHead(200, {
                        "Content-Type": "application/ipp"
                    });

                    return res.end(response);
                }

                // Ensure job directory exists (important in Docker)
                fs.mkdirSync(config.saveDirectory, { recursive: true });

                // -----------------------------------------
                // ROUTING
                // -----------------------------------------
                switch (opName) {

                    // =========================
                    // PRINTER ATTRIBUTES
                    // =========================
                    case "Get-Printer-Attributes":

                        response = ipp.serialize({
                            version: request.version,
                            statusCode: "successful-ok",
                            id: request.id,

                            "operation-attributes-tag": {
                                "attributes-charset": "utf-8",
                                "attributes-natural-language": "en-us"
                            },

                            "printer-attributes-tag": {
                                "printer-uri-supported":
                                    `http://${config.host}:${config.ippPort}/ipp/print`,

                                "printer-name": config.printerName,
                                "printer-info": "printIt Virtual Printer",
                                "printer-location": "Docker Emulator",

                                "printer-state": 3,
                                "printer-state-reasons": "none",
                                "printer-is-accepting-jobs": true,

                                "queued-job-count": 0,

                                "document-format-supported": [
                                    "application/pdf",
                                    "application/postscript",
                                    "application/octet-stream"
                                ],

                                "ipp-versions-supported": ["1.0", "1.1"],

                                "operations-supported": [
                                    0x0002,
                                    0x0004,
                                    0x0005,
                                    0x0009,
                                    0x000A,
                                    0x000B
                                ]
                            }
                        });

                        break;

                    // =========================
                    // VALIDATE JOB
                    // =========================
                    case "Validate-Job":

                        response = ipp.serialize({
                            version: request.version,
                            statusCode: "successful-ok",
                            id: request.id,

                            "operation-attributes-tag": {
                                "attributes-charset": "utf-8",
                                "attributes-natural-language": "en-us"
                            }
                        });

                        break;

                    // =========================
                    // GET JOBS (stub)
                    // =========================
                    case "Get-Jobs":

                        response = ipp.serialize({
                            version: request.version,
                            statusCode: "successful-ok",
                            id: request.id,

                            "operation-attributes-tag": {
                                "attributes-charset": "utf-8",
                                "attributes-natural-language": "en-us"
                            },

                            "job-attributes-tag": {}
                        });

                        break;

                    // =========================
                    // PRINT JOB (CORE)
                    // =========================
                    case "Print-Job": {

                        console.log("\nPRINT JOB RECEIVED");

                        const jobId = uuidv4();

                        const filePath = path.join(
                            config.saveDirectory,
                            `${jobId}.prn`
                        );

                        fs.writeFileSync(filePath, buffer);

                        console.log(`Saved print job: ${jobId}`);

                        response = ipp.serialize({
                            version: request.version,
                            statusCode: "successful-ok",
                            id: request.id,

                            "operation-attributes-tag": {
                                "attributes-charset": "utf-8",
                                "attributes-natural-language": "en-us"
                            },

                            "job-attributes-tag": {
                                "job-id": jobId,
                                "job-uri": `http://${config.host}:${config.ippPort}/jobs/${jobId}`,
                                "job-state": 3 // pending/processing-like state
                            }
                        });

                        break;
                    }

                    // =========================
                    // DEFAULT
                    // =========================
                    default:

                        console.log("Unhandled operation:", opName);

                        response = ipp.serialize({
                            version: request.version,
                            statusCode: "successful-ok",
                            id: request.id,

                            "operation-attributes-tag": {
                                "attributes-charset": "utf-8",
                                "attributes-natural-language": "en-us"
                            }
                        });

                        break;
                }

                res.writeHead(200, {
                    "Content-Type": "application/ipp"
                });

                res.end(response);

            } catch (err) {

                console.error("IPP ERROR:", err);

                res.writeHead(200, {
                    "Content-Type": "text/plain"
                });

                res.end("IPP ERROR HANDLED");
            }
        });
    });

    server.listen(config.ippPort, "0.0.0.0", () => {
        console.log(`IPP server listening on ${config.ippPort}`);
    });

    return server;
}