function aHexadecimal(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 en hexadecimal del contenido codificado en UTF-8. */
export async function calcularSha256(contenido: string): Promise<string> {
  return aHexadecimal(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(contenido)));
}

/**
 * SHA del blob que Git calcula para un fichero con este contenido en UTF-8
 * (`sha1("blob <bytes>\0" + contenido)`). Coincide con el `sha` que devuelve
 * la API de contenidos de GitHub, así que permite saber si el fichero remoto
 * ya tiene exactamente ese contenido sin descargarlo.
 */
export async function calcularShaBlobGit(contenido: string): Promise<string> {
  const cuerpo = new TextEncoder().encode(contenido);
  const cabecera = new TextEncoder().encode(`blob ${cuerpo.byteLength}\0`);
  const blob = new Uint8Array(cabecera.byteLength + cuerpo.byteLength);
  blob.set(cabecera);
  blob.set(cuerpo, cabecera.byteLength);
  return aHexadecimal(await crypto.subtle.digest('SHA-1', blob));
}
