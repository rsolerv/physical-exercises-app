import { Injectable, inject } from '@angular/core';
import {
  SesionGoogleRepositoryPort,
  type SesionGoogleGuardada,
} from '../../application/ports/sesion-google-repository.port';
import { SqliteConexionService } from './sqlite-conexion.service';

/** Adaptador SQLite de `SesionGoogleRepositoryPort` sobre la columna `ajustes_aplicacion.sesion_google`. */
@Injectable({ providedIn: 'root' })
export class SesionGoogleRepositorySqlite implements SesionGoogleRepositoryPort {
  private readonly conexion = inject(SqliteConexionService);

  async obtener(): Promise<SesionGoogleGuardada | null> {
    const filas = await this.conexion.ejecutar<{ sesion_google: string | null }>(
      'SELECT sesion_google FROM ajustes_aplicacion WHERE id = 1',
    );
    const valor = filas[0]?.sesion_google;
    return valor ? this.leer(valor) : null;
  }

  async guardar(sesion: SesionGoogleGuardada): Promise<void> {
    const valor = JSON.stringify({
      correo: sesion.correo,
      tokenAcceso: sesion.tokenAcceso,
      caducaEn: sesion.caducaEn.toISOString(),
    });
    await this.conexion.ejecutarSinResultado('UPDATE ajustes_aplicacion SET sesion_google = ? WHERE id = 1', [valor]);
  }

  async olvidar(): Promise<void> {
    await this.conexion.ejecutarSinResultado('UPDATE ajustes_aplicacion SET sesion_google = NULL WHERE id = 1');
  }

  private leer(valor: string): SesionGoogleGuardada | null {
    try {
      const datos = JSON.parse(valor) as Partial<Record<keyof SesionGoogleGuardada, unknown>>;
      const caducaEn = typeof datos.caducaEn === 'string' ? new Date(datos.caducaEn) : null;
      if (
        typeof datos.correo !== 'string' ||
        typeof datos.tokenAcceso !== 'string' ||
        !datos.tokenAcceso ||
        !caducaEn ||
        Number.isNaN(caducaEn.getTime())
      ) {
        return null;
      }
      return { correo: datos.correo, tokenAcceso: datos.tokenAcceso, caducaEn };
    } catch {
      return null;
    }
  }
}
