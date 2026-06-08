import Bonjour from "bonjour";

export function startDiscovery(config) {

    const bonjour = Bonjour();

    bonjour.publish({
        name: config.printerName,
        type: "printer",
        port: config.port,
        txt: {
            note: "printIt Virtual Printer",
            product: "(printIt Emulator)",
            ty: config.printerName
        }
    });

    console.log("mDNS printer discovery enabled");

    return bonjour;
}