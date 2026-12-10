import { Injectable, inject } from '@angular/core';
import { ProgresoDiarioRepositoryPort } from '../ports/progreso-diario-repository.port';
import { AjustesRepositoryPort } from '../ports/ajustes-repository.port';
import { TransaccionPort } from '../ports/transaccion.port';
import { ConsultarPlanificacionUseCase } from './consultar-planificacion.use-case';
import { calcularPorcentajeDia } from '../../domain/progreso-diario/calcular-porcentaje-dia';
import type { ResultadoPorcentajeDia } from '../../domain/progreso-diario/calcular-porcentaje-dia';
import { diaSemanaDeFecha } from '../../domain/planificacion/fecha-semana';

export interface CambioProgreso {
  fecha: Date;
  ejercicioId: string;
  realizadoAnterior: boolean;
}

/**
 * Caso de uso de orquestación para la Historia de Usuario 4: marcar o
 * desmarcar un ejercicio como realizado (FR-024) y obtener el porcentaje de
 * progreso de una fecha, que calcula siempre el dominio puro
 * `calcular-porcentaje-dia` (FR-025).
 */
@Injectable({ providedIn: 'root' })
export class GestionarProgresoDiarioUseCase {
  private readonly progresoDiarioRepository = inject(ProgresoDiarioRepositoryPort);
  private readonly consultarPlanificacion = inject(ConsultarPlanificacionUseCase);
  private readonly ajustesRepository = inject(AjustesRepositoryPort);
  private readonly transaccion = inject(TransaccionPort);

  async marcar(fecha: Date, ejercicioId: string, realizado: boolean): Promise<CambioProgreso> {
    const registros = await this.progresoDiarioRepository.obtenerPorFecha(fecha);
    const cambio: CambioProgreso = {
      fecha,
      ejercicioId,
      realizadoAnterior: registros.some((registro) => registro.ejercicioId === ejercicioId && registro.realizado),
    };
    await this.guardarConCambiosPendientes(fecha, ejercicioId, realizado);
    return cambio;
  }

  async restaurarCambio(cambio: CambioProgreso): Promise<void> {
    await this.guardarConCambiosPendientes(cambio.fecha, cambio.ejercicioId, cambio.realizadoAnterior);
  }

  private guardarConCambiosPendientes(fecha: Date, ejercicioId: string, realizado: boolean): Promise<void> {
    return this.transaccion.ejecutar(async () => {
      await this.progresoDiarioRepository.marcar(fecha, ejercicioId, realizado);
      await this.ajustesRepository.marcarCambiosLocalesPendientes();
    });
  }

  async obtenerProgresoDeFecha(fecha: Date): Promise<ResultadoPorcentajeDia> {
    const planificacion = await this.consultarPlanificacion.obtenerDeFecha(fecha);
    const ejercicioIdsPlanificados = planificacion
      ? this.consultarPlanificacion.obtenerEjerciciosDelDia(planificacion, diaSemanaDeFecha(fecha))
      : [];
    const registros = await this.progresoDiarioRepository.obtenerPorFecha(fecha);
    return calcularPorcentajeDia(ejercicioIdsPlanificados, registros);
  }
}
