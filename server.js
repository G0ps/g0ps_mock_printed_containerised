import fs from "fs";
import express from "express";

import { startTCPServer } from "./core/tcpServer.js";

const app = express();

const config = JSON.parse(
    fs.readFileSync("./config/printer.json")
);

if (!fs.existsSync(config.saveDirectory)) {
    fs.mkdirSync(config.saveDirectory);
}

startTCPServer(config);

app.get("/status", (req, res) => {
    res.json({
        printer: config.printerName,
        status: config.status
    });
});

app.listen(3000, () => {
    console.log("API running on port 3000");
});