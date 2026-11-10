// Imágenes de producto del POS, guardadas en el navegador (IndexedDB).
//
// Se guardan en el propio módulo de Ventas: funcionan sin conexión, igual que
// la cola offline, y no tocan el catálogo de Inventario. Antes de guardar, la
// foto se reduce a 320 px y se convierte a JPEG (≈20–40 KB por producto).
const DB = "farma_pos_imagenes";
const STORE = "imagenes";
const LADO_MAXIMO = 320;
const TAMANO_MAXIMO_ORIGINAL = 8 * 1024 * 1024;

const disponible = () => typeof indexedDB !== "undefined" && indexedDB !== null;

function abrir() {
  return new Promise((resolve, reject) => {
    if (!disponible()) return reject(new Error("IndexedDB no disponible"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function operar(modo, fn) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, modo);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

/** @returns {Promise<Record<string, string>>} productoId → data URL */
export async function cargarImagenes() {
  if (!disponible()) return {};
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const resultado = {};
    const cursor = db.transaction(STORE, "readonly").objectStore(STORE).openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return resolve(resultado);
      resultado[c.key] = c.value;
      c.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}

export const guardarImagen = (productoId, dataUrl) => operar("readwrite", (s) => s.put(dataUrl, productoId));
export const eliminarImagen = (productoId) => operar("readwrite", (s) => s.delete(productoId));

/** Reduce y comprime la foto elegida. @returns {Promise<string>} data URL JPEG */
export async function prepararImagen(archivo) {
  if (!archivo || !archivo.type.startsWith("image/")) throw new Error("El archivo no es una imagen");
  if (archivo.size > TAMANO_MAXIMO_ORIGINAL) throw new Error("La imagen supera los 8 MB");

  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("No se pudo leer la imagen"));
      i.src = url;
    });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; // fondo blanco para PNG con transparencia
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
