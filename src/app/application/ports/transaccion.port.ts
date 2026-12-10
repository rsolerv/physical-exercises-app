/**
 * Puerto de aplicación para agrupar varias escrituras de persistencia en una
 * única transacción: o se guardan todas o no se guarda ninguna. Los casos de
 * uso lo usan para que el aviso de cambios locales pendientes se guarde junto
 * con los datos que lo provocan.
 */
export abstract class TransaccionPort {
  abstract ejecutar<T>(operacion: () => Promise<T>): Promise<T>;
}
