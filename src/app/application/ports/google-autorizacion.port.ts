export abstract class GoogleAutorizacionPort {
  abstract conectar(): Promise<{ correo: string; nombre: string | null }>;

  /**
   * Restaura la cuenta conectada al abrir la aplicación. Devuelve `true` si hay
   * una autorización guardada vigente para ella, de modo que se puede sincronizar
   * sin abrir la ventana de Google. Nunca abre ninguna ventana.
   */
  abstract restaurarSesion(correo: string): Promise<boolean>;

  /** Puede abrir la ventana de Google: solo debe invocarse a raíz de una acción de la persona. */
  abstract obtenerTokenAcceso(): Promise<string>;

  /** Olvida el token en memoria y el guardado (por ejemplo, si Google lo rechaza). */
  abstract descartarTokenAcceso(): Promise<void>;

  abstract desconectar(): Promise<void>;
}
