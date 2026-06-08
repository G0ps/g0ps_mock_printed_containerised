import net from "net";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";

export function startTCPServer(config) {
    const server = net.createServer((socket) => {

        console.log("New print connection");

        const chunks = [];
        const jobId = uuidv4();

        socket.on("data", (chunk) => {
            chunks.push(chunk);
        });

        socket.on("end", () => {

            const buffer = Buffer.concat(chunks);

            fs.mkdirSync(config.saveDirectory, { recursive: true });

            const filePath = path.join(
                config.saveDirectory,
                `${jobId}.prn`
            );

            fs.writeFileSync(filePath, buffer);

            console.log(`Saved print job: ${jobId}`);
            console.log(`Size: ${buffer.length} bytes`);
        });

        socket.on("error", (err) => {
            console.error("Socket error:", err);
        });

    });

    server.listen(config.port, "0.0.0.0", () => {
        console.log(`Printer emulator listening on port ${config.port}`);
    });

    return server;
}