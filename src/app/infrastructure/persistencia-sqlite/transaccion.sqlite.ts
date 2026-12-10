import { Injectable, inject } from '@angular/core';
import { TransaccionPort } from '../../application/ports/transaccion.port';
import { SqliteConexionService } from './sqlite-conexion.service';

/** Adaptador SQLite del puerto `TransaccionPort`. */
@Injectable({ providedIn: 'root' })
export class TransaccionSqlite implements TransaccionPort {
  private readonly conexion = inject(SqliteConexionService);

  ejecutar<T>(operacion: () => Promise<T>): Promise<T> {
    return this.conexion.transaccion(operacion);
  }
}
