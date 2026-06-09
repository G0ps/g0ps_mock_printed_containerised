import net from "net";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";

export function startTCPServer(config, engine) {

  const server = net.createServer((socket) => {

    const remoteAddr = `${socket.remoteAddress}:${socket.remotePort}`;
    console.log(`[TCP] New connection from ${remoteAddr}`);

    const chunks  = [];
    const jobId   = uuidv4();
    let timedOut  = false;

    // Safety: close idle connections after 30s
    const idleTimeout = setTimeout(() => {
      if (chunks.length === 0) {
        timedOut = true;
        console.warn(`[TCP] Idle connection from ${remoteAddr} — closing`);
        socket.destroy();
      }
    }, 30000);

    socket.on("data", (chunk) => {
      chunks.push(chunk);
    });

    socket.on("end", () => {
      clearTimeout(idleTimeout);
      if (timedOut) return;

      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        console.warn("[TCP] Empty job received — ignoring");
        return;
      }

      fs.mkdirSync(config.saveDirectory, { recursive: true });

      const filePath = path.join(config.saveDirectory, `${jobId}.prn`);
      fs.writeFileSync(filePath, buffer);

      console.log(`[TCP] Job data saved: ${jobId} (${buffer.length} bytes)`);

      // Submit to engine — same lifecycle as IPP jobs
      engine.submitJob({
        jobId,
        jobName: `TCP-${jobId.slice(0, 6)}`,
        fileSize: buffer.length,
        filePath,
        format: "application/octet-stream"
      });
    });

    socket.on("error", (err) => {
      clearTimeout(idleTimeout);
      console.error(`[TCP] Socket error from ${remoteAddr}:`, err.message);
    });

    socket.on("close", () => {
      clearTimeout(idleTimeout);
    });
  });

  server.listen(config.port, "0.0.0.0", () => {
    console.log(`[TCP] Raw printer port listening on :${config.port}`);
  });

  return server;
}