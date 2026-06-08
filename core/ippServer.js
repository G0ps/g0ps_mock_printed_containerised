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
        0x000A: "Cancel-Job"
    };

    const server = http.createServer((req, res) => {

        const chunks = [];

        req.on("data", chunk => chunks.push(chunk));

        req.on("end", () => {

            try {

                const buffer = Buffer.concat(chunks);

                // -----------------------------------------
                // Ignore non-IPP (browser / probes safety)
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
                // UNKNOWN OPERATION SAFETY
                // -----------------------------------------
                if (!opName) {
                    console.log("Skipping unknown IPP packet");

                    response = ipp.serialize({
                        version: request.version || "1.0",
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

                // -----------------------------------------
                // ROUTING
                // -----------------------------------------
                switch (opName) {

                    // =========================
                    // GET PRINTER ATTRIBUTES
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

                                "uri-authentication-supported": "none",
                                "uri-security-supported": "none",

                                "printer-name": config.printerName,
                                "printer-info": "printIt Virtual Printer",
                                "printer-location": "Local Emulator",

                                "printer-make-and-model":
                                    "printIt IPP Emulator v1",

                                "printer-state": 3,
                                "printer-state-reasons": "none",
                                "printer-is-accepting-jobs": true,

                                "queued-job-count": 0,

                                "charset-configured": "utf-8",
                                "charset-supported": ["utf-8"],

                                "natural-language-configured": "en-us",
                                "generated-natural-language-supported": ["en-us"],

                                "document-format-default": "application/octet-stream",
                                "document-format-supported": [
                                    "application/pdf",
                                    "application/postscript",
                                    "application/octet-stream"
                                ],

                                "operations-supported": [
                                    0x0002,
                                    0x0004,
                                    0x0008,
                                    0x0009,
                                    0x000B
                                ],

                                "ipp-versions-supported": ["1.0", "1.1"],

                                "multiple-document-jobs-supported": false,
                                "compression-supported": "none",
                                "pdl-override-supported": "not-attempted",

                                "color-supported": true,

                                "copies-supported": [1, 999],

                                "media-supported": [
                                    "iso_a4_210x297mm",
                                    "na_letter_8.5x11in"
                                ],

                                "sides-supported": [
                                    "one-sided",
                                    "two-sided-long-edge"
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
                    // GET JOBS
                    // =========================
                    case "Get-Jobs":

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
                    // PRINT JOB
                    // =========================
                    case "Print-Job":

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
                                "job-id": 1,
                                "job-uri": `http://${config.host}:${config.ippPort}/jobs/1`,
                                "job-state": 9
                            }
                        });

                        break;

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
}