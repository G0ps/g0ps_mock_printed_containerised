# 🖨️ IPP Virtual Printer Setup (Containerised System)

This system now runs inside a **Docker container**, meaning:

* No manual Node.js setup required
* Same behavior across Windows / Linux
* Print jobs persist via mounted volume
* IPP + TCP + API all exposed from container

---

# 🚀 QUICK START (DOCKER)

## 🔹 STEP 1 — Build Image

```bash
docker build -t printit-emulator .
```

---

## 🔹 STEP 2 — Run Container

### Windows (PowerShell)

```bash
docker run -d ^
  --name printit ^
  -p 3000:3000 ^
  -p 9100:9100 ^
  -p 8631:8631 ^
  -v %cd%/jobs:/app/jobs ^
  printit-emulator
```

### Linux / macOS

```bash
docker run -d \
  --name printit \
  -p 3000:3000 \
  -p 9100:9100 \
  -p 8631:8631 \
  -v $(pwd)/jobs:/app/jobs \
  printit-emulator
```

---

## 🔹 STEP 3 — Verify Container is Running

```bash
docker ps
```

---

## 🔹 STEP 4 — Check Logs

```bash
docker logs -f printit
```

Expected output:

```text
IPP server listening on 8631
Printer emulator listening on 9100
API running on port 3000
```

---

# 🖨️ IPP Virtual Printer Setup (Windows Client Side)

Even though backend is containerised, Windows connects the same way.

---

## 🔹 STEP 5 — Find Your Machine IP

Run on host machine:

```bash
ipconfig
```

Find:

```text
Wireless LAN adapter Wi-Fi
IPv4 Address: <your-ip>
```

---

## 🔹 STEP 6 — IPP Endpoint (IMPORTANT)

Your printer endpoint becomes:

```text
http://<your-ip>:8631/ipp/print
```

---

## 🔹 STEP 7 — Add Printer in Windows

Go to:

```text
Settings → Bluetooth & Devices → Printers & Scanners → Add Device
```

---

## 🔹 STEP 8 — Manual Add Flow

Click:

```text
The printer that I want isn't listed
```

Then select:

```text
Select a shared printer by name
```

---

## 🔹 STEP 9 — Enter IPP URL

Paste:

```text
http://<your-ip>:8631/ipp/print
```

Click **Next**

---

## 🔹 STEP 10 — Choose Driver

Select:

```text
Generic → Text Only
```

OR (if available):

```text
Microsoft IPP Class Driver
```

---

## 🔹 STEP 11 — Finish Setup

Printer name:

```text
printIt Virtual Printer
```

Finish setup.

---

# 🧪 TEST PRINT FLOW

When you print a test page, your container logs should show:

```text
IPP REQUEST
Operation: Get-Printer-Attributes

IPP REQUEST
Operation: Print-Job
PRINT JOB RECEIVED
Saved print job: <uuid>
```

---

# 📁 WHERE FILES ARE SAVED (IMPORTANT)

All print jobs are stored on your HOST machine:

```text
./jobs/
```

Inside container:

```text
/app/jobs/
```

---

# 🧠 WHAT CHANGED (NOW CONTAINERISED)

| Feature      | Before         | Now              |
| ------------ | -------------- | ---------------- |
| Runtime      | Node.js local  | Docker container |
| File storage | Local disk     | Volume mounted   |
| Ports        | manual         | Docker exposed   |
| Deployment   | OS dependent   | portable         |
| Setup        | manual install | single command   |

---

# ⚡ OPTIONAL DEBUG COMMANDS

### Enter container:

```bash
docker exec -it printit sh
```

### Check job files:

```bash
ls /app/jobs
```

---
