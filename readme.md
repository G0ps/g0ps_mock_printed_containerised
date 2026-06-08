Got it — here is the **clean, correct, step-by-step flow for your CURRENT setup (no abstraction, just practical working steps).**

---

# 🖨️ IPP Virtual Printer Setup (Current System)

## 🔹 STEP 1 — Start your Node IPP Server

Run:

```bash
node server.js

```

You should see:

```text
IPP server listening on 8631
Printer emulator listening on 9100
API running on port 3000

```

Leave this running.

---

## 🔹 STEP 2 — Find your correct IP

Run:

```bash
ipconfig

```

Use ONLY this interface:

```text
Wireless LAN adapter Wi-Fi
IPv4 Address: <yourip>

```

So your printer URL base becomes:

```text
http://<yourip>

```

---

## 🔹 STEP 3 — Confirm IPP endpoint

Your printer endpoint is:

```text
http://<yourip>/ipp/print

```

This is what Windows will connect to.

---

## 🔹 STEP 4 — Add Printer in Windows

Go to:

```text
Settings → Bluetooth & Devices → Printers & Scanners → Add Device

```

---

## 🔹 STEP 5 — Manual Add Flow

Click:

```text
The printer that I want isn't listed

```

Then choose:

```text
Select a shared printer by name

```

---

## 🔹 STEP 6 — Enter IPP URL

Paste:

```text
http://<yourip>/ipp/print

```

Click Next.

---

## 🔹 STEP 7 — Choose Driver

In the driver selection screen:

Choose:

```text
Generic → Text Only

```

*(or)*

```text
Microsoft IPP Class Driver (if available)

```

But for your emulator:

* ✔️ **Generic → Text Only** works as a solid fallback.
* ✔️ **IPP Class Driver** is ideal when completely stable.

---

## 🔹 STEP 8 — Finish Setup

Give it a name:

```text
printIt Virtual Printer

```

Click Finish.

---

## 🔹 STEP 9 — Test Print

Now, print a test page.

---

# 🔥 WHAT SHOULD HAPPEN IN YOUR NODE SERVER

You should see logs like:

```text
IPP REQUEST
Operation: Get-Printer-Attributes

IPP REQUEST
Operation: Print-Job
PRINT JOB RECEIVED
Saved print job: <uuid>

```

---