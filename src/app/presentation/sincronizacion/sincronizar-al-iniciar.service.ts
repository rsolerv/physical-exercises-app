import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AjustesRepositoryPort } from '../../application/ports/ajustes-repository.port';
import { GoogleAutorizacionPort } from '../../application/ports/google-autorizacion.port';
import { SincronizarUseCase } from '../../application/casos-uso/sincronizar.use-case';
import { MensajeFeedbackService } from '../compartido/ui/mensaje-feedback.service';
import { ErrorAutorizacionGoogle } from '../../domain/errores/errores-dominio';

const MENSAJE_RECONEXION_GOOGLE =
  'La conexión con Google necesita que vuelvas a conectar tu cuenta. Ve a Sincronización para continuar.';

@Injectable({ providedIn: 'root' })
export class SincronizarAlIniciarService {
  private readonly ajustesRepository = inject(AjustesRepositoryPort);
  private readonly googleAutorizacion = inject(GoogleAutorizacionPort);
  private readonly sincronizar = inject(SincronizarUseCase);
  private readonly mensajeFeedback = inject(MensajeFeedbackService);
  private readonly router = inject(Router);
  private iniciado = false;
  private readonly enCursoInterno = signal(false);
  /** Verdadero mientras dura la sincronización inicial; la interfaz no admite interacción hasta que termina. */
  readonly enCurso = this.enCursoInterno.asReadonly();

  async ejecutar(): Promise<void> {
    if (this.iniciado) return;
    this.iniciado = true;
    this.enCursoInterno.set(true);

    try {
      const ajustes = await this.ajustesRepository.obtener();
      const sesionGoogleVigente = ajustes.cuentaGoogle
        ? await this.googleAutorizacion.restaurarSesion(ajustes.cuentaGoogle)
        : false;
      if (ajustes.metodoSincronizacion === null) return;
      // Sin una pulsación de la persona, el navegador bloquearía la ventana de Google (FR-013).
      if (ajustes.metodoSincronizacion === 'google' && !sesionGoogleVigente) {
        this.mensajeFeedback.mostrarError(MENSAJE_RECONEXION_GOOGLE);
        return;
      }

      const resultado = await this.sincronizar.sincronizar();
      if (!resultado) return;

      if (resultado.tipo === 'conflicto') return;

      this.mensajeFeedback.mostrarExito('Sincronización automática completada.');
    } catch (error) {
      const mensaje =
        error instanceof ErrorAutorizacionGoogle
          ? MENSAJE_RECONEXION_GOOGLE
          : error instanceof Error
            ? error.message
            : 'No se ha podido sincronizar al iniciar la aplicación.';
      this.mensajeFeedback.mostrarError(mensaje);
    } finally {
      this.enCursoInterno.set(false);
    }
  }
}