/**
 * Reduce la foto a un JPEG de máx. 1600 px antes de subirla.
 * Una foto de celular pesa 5-10 MB; así queda en ~300-500 KB, que importa
 * con datos móviles y para que la cola offline no llene el almacenamiento.
 */
export async function compressImage(file: File, max = 1600, quality = 0.8): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("compress"))), "image/jpeg", quality),
    );
  } catch {
    return file;
  }
}
