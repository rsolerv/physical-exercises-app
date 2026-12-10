import { Injectable, inject } from '@angular/core';
import type { DatosNuevaPlanificacion, DiaSemana, Planificacion } from '../../domain/planificacion/planificacion.entity';
import { PlanificacionRepositoryPort } from '../ports/planificacion-repository.port';
import { AjustesRepositoryPort } from '../ports/ajustes-repository.port';
import { TransaccionPort } from '../ports/transaccion.port';

/**
 * Caso de uso de orquestación para la Historia de Usuario 3: crear
 * planificaciones concretas o plantillas, asignar/quitar ejercicios por día,
 * duplicar y crear una planificación concreta a partir de una plantilla
 * (FR-017…FR-022). Marca `cambiosLocalesPendientes` en la misma transacción
 * que guarda cada operación.
 */
@Injectable({ providedIn: 'root' })
export class GestionarPlanificacionUseCase {
  private readonly planificacionRepository = inject(PlanificacionRepositoryPort);
  private readonly ajustesRepository = inject(AjustesRepositoryPort);
  private readonly transaccion = inject(TransaccionPort);

  async crear(datos: DatosNuevaPlanificacion): Promise<Planificacion> {
    return this.guardarConCambiosPendientes(() => this.planificacionRepository.crear(datos));
  }

  async actualizar(id: string, cambios: Partial<DatosNuevaPlanificacion>): Promise<Planificacion> {
    return this.guardarConCambiosPendientes(() => this.planificacionRepository.actualizar(id, cambios));
  }

  async duplicar(id: string, nuevoNombre: string): Promise<Planificacion> {
    return this.guardarConCambiosPendientes(() => this.planificacionRepository.duplicar(id, nuevoNombre));
  }

  async asignarEjercicioADia(planificacionId: string, dia: DiaSemana, ejercicioId: string): Promise<void> {
    await this.guardarConCambiosPendientes(() =>
      this.planificacionRepository.asignarEjercicioADia(planificacionId, dia, ejercicioId)
    );
  }

  async quitarEjercicioDeDia(planificacionId: string, dia: DiaSemana, ejercicioId: string): Promise<void> {
    await this.guardarConCambiosPendientes(() =>
      this.planificacionRepository.quitarEjercicioDeDia(planificacionId, dia, ejercicioId)
    );
  }

  /** Crea una planificación concreta a partir de una plantilla, asignándole un lunes (FR-018, FR-019). */
  async crearDesdeTemplate(plantillaId: string, nombre: string, fechaInicio: string): Promise<Planificacion> {
    return this.guardarConCambiosPendientes(async () => {
      const copia = await this.planificacionRepository.duplicar(plantillaId, nombre);
      return this.planificacionRepository.actualizar(copia.id, { fechaInicio });
    });
  }

  private guardarConCambiosPendientes<T>(guardar: () => Promise<T>): Promise<T> {
    return this.transaccion.ejecutar(async () => {
      const resultado = await guardar();
      await this.ajustesRepository.marcarCambiosLocalesPendientes();
      return resultado;
    });
  }
}
