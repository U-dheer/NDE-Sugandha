// Web Bluetooth service for ESC/POS thermal printers
// Works on Chrome/Edge (Android + Desktop). iOS Safari is not supported.

const PRINTER_KEY = 'bt_printer';

// Common BLE service UUIDs used by thermal receipt printers
const THERMAL_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',  // common Chinese BLE thermal printers
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',  // another common BLE printer service
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',  // ISSC BLE serial (Microchip)
  '0000ff00-0000-1000-8000-00805f9b34fb',  // generic serial profile
  '0000ffe0-0000-1000-8000-00805f9b34fb',  // HM-10 BLE module
];

export function isBluetoothSupported() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

export function getSavedPrinter() {
  try { return JSON.parse(localStorage.getItem(PRINTER_KEY) || 'null'); }
  catch { return null; }
}

export function clearSavedPrinter() {
  localStorage.removeItem(PRINTER_KEY);
}

async function findWritableChar(server) {
  // Try known thermal printer services first
  for (const uuid of THERMAL_SERVICES) {
    try {
      const svc   = await server.getPrimaryService(uuid);
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties.write || ch.properties.writeWithoutResponse) return ch;
      }
    } catch { /* service not present — try next */ }
  }
  // Fallback: enumerate all available services
  try {
    const services = await server.getPrimaryServices();
    for (const svc of services) {
      try {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.write || ch.properties.writeWithoutResponse) return ch;
        }
      } catch { /* skip */ }
    }
  } catch { /* skip */ }
  return null;
}

// Pair a new printer — must be triggered by a user gesture (button click)
export async function scanAndPairPrinter() {
  if (!isBluetoothSupported()) throw new Error('WEB_BLUETOOTH_UNSUPPORTED');

  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: THERMAL_SERVICES,
  });

  // Save immediately after user picks the device
  const info = { id: device.id, name: device.name || 'Bluetooth Printer' };
  localStorage.setItem(PRINTER_KEY, JSON.stringify(info));

  // Quick connect to verify a writable characteristic exists
  try {
    const server = await device.gatt.connect();
    const ch     = await findWritableChar(server);
    server.disconnect();
    if (!ch) throw new Error('NO_WRITABLE_CHARACTERISTIC');
  } catch (err) {
    if (err.message === 'NO_WRITABLE_CHARACTERISTIC') throw err;
    // Connection errors on verify are non-fatal; printer is still saved
  }

  return info;
}

// Retrieve the previously authorized device (Chrome 85+)
async function getAuthorizedDevice() {
  if (!navigator.bluetooth?.getDevices) return null;
  try {
    const devices = await navigator.bluetooth.getDevices();
    if (!devices.length) return null;
    const saved = getSavedPrinter();
    if (saved) {
      const match = devices.find(d => d.id === saved.id);
      if (match) return match;
    }
    return devices[0];
  } catch { return null; }
}

// Send a Uint8Array to the linked printer
export async function sendToPrinter(data) {
  if (!isBluetoothSupported()) throw new Error('WEB_BLUETOOTH_UNSUPPORTED');

  const device = await getAuthorizedDevice();
  if (!device) throw new Error('NO_DEVICE');

  const server = await device.gatt.connect();
  const ch     = await findWritableChar(server);
  if (!ch) { server.disconnect(); throw new Error('NO_WRITABLE_CHARACTERISTIC'); }

  const CHUNK = 200;
  for (let i = 0; i < data.length; i += CHUNK) {
    const slice = data.slice(i, i + CHUNK);
    try {
      if (ch.properties.writeWithoutResponse) {
        await ch.writeValueWithoutResponse(slice);
      } else {
        await ch.writeValue(slice);
      }
    } catch {
      // writeValue is deprecated in newer Chrome — try the new API
      await ch.writeValueWithResponse(slice);
    }
    if (i + CHUNK < data.length) await new Promise(r => setTimeout(r, 60));
  }

  server.disconnect();
}
