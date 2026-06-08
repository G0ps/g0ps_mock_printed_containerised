import fs from "fs";
import express from "express";

import { startTCPServer } from "./core/tcpServer.js";
import { startDiscovery } from "./core/discovery.js";
import { startIPPServer } from "./core/ippServer.js";

const app = express();

const config = JSON.parse(
    fs.readFileSync("./config/printer.json")
);

// ✅ ensure absolute container path exists
fs.mkdirSync(config.saveDirectory, { recursive: true });

startTCPServer(config);
startIPPServer(config);

if (config.discovery) {
    startDiscovery(config);
}

app.get("/status", (req, res) => {
    res.json({
        printer: config.printerName,
        status: config.status
    });
});

app.listen(3000, "0.0.0.0", () => {
    console.log("API running on port 3000");
});