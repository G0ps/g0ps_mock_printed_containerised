import Bonjour from "bonjour";

export function startDiscovery(config) {
  const bonjour = Bonjour();

  bonjour.publish({
    name: config.printerName,
    type: "ipp",
    port: config.ippPort,
    txt: {
      ty:      config.printerName,
      note:    "printIt Emulator",
      product: "(Virtual Printer)",
      rp:      "ipp/print"
    }
  });

  console.log("[Discovery] IPP Bonjour discovery enabled");
  return bonjour;
}