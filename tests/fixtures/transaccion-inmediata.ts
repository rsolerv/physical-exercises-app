import type { Provider } from '@angular/core';
import { TransaccionPort } from '../../src/app/application/ports/transaccion.port';

/** Doble de `TransaccionPort` que ejecuta la operación directamente, para pruebas con repositorios simulados. */
export const PROVEEDOR_TRANSACCION_INMEDIATA: Provider = {
  provide: TransaccionPort,
  useValue: { ejecutar: <T>(operacion: () => Promise<T>) => operacion() },
};
