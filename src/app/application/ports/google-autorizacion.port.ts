export abstract class GoogleAutorizacionPort {
  abstract conectar(): Promise<{ correo: string; nombre: string | null }>;

  abstract restaurarCuentaConectada(correo: string): void;

  abstract obtenerTokenAcceso(): Promise<string>;

  abstract desconectar(): Promise<void>;
}
