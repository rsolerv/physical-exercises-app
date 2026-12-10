import { Injectable, inject } from '@angular/core';
import type { DatosNuevoEjercicio, Ejercicio } from '../../domain/ejercicio/ejercicio.entity';
import type { DiaSemana } from '../../domain/planificacion/planificacion.entity';
import { validarEjercicio } from '../../domain/ejercicio/validar-ejercicio';
import { EjercicioRepositoryPort } from '../ports/ejercicio-repository.port';
import { AjustesRepositoryPort } from '../ports/ajustes-repository.port';
import { TransaccionPort } from '../ports/transaccion.port';
import { PlanificacionRepositoryPort } from '../ports/planificacion-repository.port';
import { ErrorNoEncontrado } from '../../domain/errores/errores-dominio';

export interface EliminacionEjercicio {
  ejercicio: Ejercicio;
  asignaciones: { planificacionId: string; dia: DiaSemana }[];
}

/**
 * Caso de uso de orquestación para la Historia de Usuario 1: crear, modificar
 * y eliminar ejercicios (FR-004). Valida con el dominio antes de guardar y
 * marca `cambiosLocalesPendientes` en la misma transacción que guarda cada
 * operación, para que la próxima sincronización (Historia de Usuario 5) sepa
 * que hay cambios que subir.
 */
@Injectable({ providedIn: 'root' })
export class GestionarEjercicioUseCase {
  private readonly ejercicioRepository = inject(EjercicioRepositoryPort);
  private readonly ajustesRepository = inject(AjustesRepositoryPort);
  private readonly planificacionRepository = inject(PlanificacionRepositoryPort);
  private readonly transaccion = inject(TransaccionPort);

  async crear(datos: DatosNuevoEjercicio): Promise<Ejercicio> {
    validarEjercicio(datos);
    return this.guardarConCambiosPendientes(() => this.ejercicioRepository.crear(datos));
  }

  async actualizar(id: string, cambios: Partial<DatosNuevoEjercicio>): Promise<Ejercicio> {
    return this.guardarConCambiosPendientes(() => this.ejercicioRepository.actualizar(id, cambios));
  }

  async eliminar(id: string): Promise<EliminacionEjercicio> {
    const ejercicio = await this.ejercicioRepository.obtenerPorId(id);
    if (!ejercicio) throw new ErrorNoEncontrado(`No existe el ejercicio "${id}".`);
    const planificaciones = await this.planificacionRepository.listarPorEjercicio(id);
    const asignaciones = planificaciones.flatMap((planificacion) =>
      planificacion.dias
        .filter((dia) => dia.ejercicioIds.includes(id))
        .map((dia) => ({ planificacionId: planificacion.id, dia: dia.diaSemana }))
    );
    await this.guardarConCambiosPendientes(() => this.ejercicioRepository.eliminar(id));
    return { ejercicio, asignaciones };
  }

  async restaurarEliminacion(snapshot: EliminacionEjercicio): Promise<void> {
    await this.guardarConCambiosPendientes(async () => {
      await this.ejercicioRepository.restaurar(snapshot.ejercicio);
      for (const asignacion of snapshot.asignaciones) {
        await this.planificacionRepository.asignarEjercicioADia(
          asignacion.planificacionId,
          asignacion.dia,
          snapshot.ejercicio.id
        );
      }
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
