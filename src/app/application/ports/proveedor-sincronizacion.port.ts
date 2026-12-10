import type { ExportacionJSON, ImagenArchivoJSON } from './github-sync.port';

export type LecturaRemota = { existe: false } | { existe: true; datos: ExportacionJSON; version: string };

export abstract class ProveedorSincronizacionPort {
  /** `version` solo cambia cuando se escribe contenido nuevo en `datos.json`, no por cambios internos del servicio. */
  abstract leerRemoto(): Promise<LecturaRemota>;

  /**
   * Sube solo las imágenes cuyo contenido (por hash) difiere del remoto,
   * escribe `datos.json` si la versión remota sigue siendo `versionEsperada`
   * y, después, borra las imágenes remotas que ya no se referencian.
   */
  abstract escribirRemoto(
    datos: ExportacionJSON,
    imagenes: ImagenArchivoJSON[],
    versionEsperada: string | null
  ): Promise<{ versionNueva: string }>;

  abstract leerImagen(ruta: string): Promise<ImagenArchivoJSON>;
}
