/** Autorización temporal de Google guardada en el dispositivo (spec 002, FR-013 y FR-018). */
export interface SesionGoogleGuardada {
  correo: string;
  tokenAcceso: string;
  caducaEn: Date;
}

/**
 * Persistencia local de la sesión de Google, separada de `AjustesRepositoryPort`
 * para que el token solo lo vea el adaptador de autorización y nunca llegue a
 * la interfaz ni a las exportaciones.
 */
export abstract class SesionGoogleRepositoryPort {
  abstract obtener(): Promise<SesionGoogleGuardada | null>;

  abstract guardar(sesion: SesionGoogleGuardada): Promise<void>;

  abstract olvidar(): Promise<void>;
}
