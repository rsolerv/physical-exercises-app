import { Injectable, inject } from '@angular/core';
import type { Categoria } from '../../domain/categoria/categoria.entity';
import { CategoriaRepositoryPort } from '../ports/categoria-repository.port';
import { EjercicioRepositoryPort } from '../ports/ejercicio-repository.port';
import { AjustesRepositoryPort } from '../ports/ajustes-repository.port';
import { TransaccionPort } from '../ports/transaccion.port';
import { ErrorNoEncontrado, ErrorOperacionNoPermitida } from '../../domain/errores/errores-dominio';

export interface EliminacionCategoria {
  categoria: Categoria;
  ejercicios: { id: string; categoriaIds: string[] }[];
}

/**
 * Caso de uso de orquestación para la Historia de Usuario 1: crear, modificar
 * y eliminar categorías (FR-009). Al eliminar, impide la operación si algún
 * ejercicio se quedaría sin categoría; en caso contrario retira la categoría
 * antes de borrarla (FR-011).
 */
@Injectable({ providedIn: 'root' })
export class GestionarCategoriaUseCase {
  private readonly categoriaRepository = inject(CategoriaRepositoryPort);
  private readonly ejercicioRepository = inject(EjercicioRepositoryPort);
  private readonly ajustesRepository = inject(AjustesRepositoryPort);
  private readonly transaccion = inject(TransaccionPort);

  async crear(nombre: string, descripcion?: string): Promise<Categoria> {
    return this.guardarConCambiosPendientes(() => this.categoriaRepository.crear(nombre, descripcion));
  }

  async actualizar(id: string, cambios: { nombre?: string; descripcion?: string }): Promise<Categoria> {
    return this.guardarConCambiosPendientes(() => this.categoriaRepository.actualizar(id, cambios));
  }

  async eliminar(id: string): Promise<EliminacionCategoria> {
    const categoria = await this.categoriaRepository.obtenerPorId(id);
    if (!categoria) throw new ErrorNoEncontrado(`No existe la categoría "${id}".`);
    const todosLosEjercicios = await this.ejercicioRepository.listarTodos();
    const afectados = todosLosEjercicios.filter((ejercicio) => ejercicio.categoriaIds.includes(id));
    const sinCategoria = afectados.filter((ejercicio) => !ejercicio.categoriaIds.some((categoriaId) => categoriaId !== id));
    if (sinCategoria.length > 0) {
      const nombres = sinCategoria.map((ejercicio) => `«${ejercicio.nombre}»`);
      throw new ErrorOperacionNoPermitida(
        `No se puede eliminar la categoría porque estos ejercicios solo la tienen asignada: ${nombres.join(', ')}. ` +
          'Asigna otra categoría a esos ejercicios antes de eliminarla.'
      );
    }
    const ejercicios = afectados.map(({ id: ejercicioId, categoriaIds }) => ({
      id: ejercicioId,
      categoriaIds: [...categoriaIds],
    }));
    await this.guardarConCambiosPendientes(async () => {
      await this.ejercicioRepository.quitarCategoriaDeTodos(id);
      await this.categoriaRepository.eliminar(id);
    });
    return { categoria, ejercicios };
  }

  async restaurarEliminacion(snapshot: EliminacionCategoria): Promise<void> {
    await this.guardarConCambiosPendientes(async () => {
      await this.categoriaRepository.restaurar(snapshot.categoria);
      for (const ejercicio of snapshot.ejercicios) {
        await this.ejercicioRepository.actualizar(ejercicio.id, { categoriaIds: ejercicio.categoriaIds });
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
