import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AjustesRepositoryPort } from '../../../src/app/application/ports/ajustes-repository.port';
import { GoogleAutorizacionPort } from '../../../src/app/application/ports/google-autorizacion.port';
import { SincronizarUseCase } from '../../../src/app/application/casos-uso/sincronizar.use-case';
import { MensajeFeedbackService } from '../../../src/app/presentation/compartido/ui/mensaje-feedback.service';
import { SincronizarAlIniciarService } from '../../../src/app/presentation/sincronizacion/sincronizar-al-iniciar.service';
import { ErrorAutorizacionGoogle } from '../../../src/app/domain/errores/errores-dominio';

const MENSAJE_RECONEXION =
  'La conexión con Google necesita que vuelvas a conectar tu cuenta. Ve a Sincronización para continuar.';

describe('SincronizarAlIniciarService', () => {
  let obtenerAjustes: ReturnType<typeof vi.fn>;
  let sincronizar: ReturnType<typeof vi.fn>;
  let navegar: ReturnType<typeof vi.fn>;
  let mostrarExito: ReturnType<typeof vi.fn>;
  let mostrarError: ReturnType<typeof vi.fn>;
  let restaurarSesion: ReturnType<typeof vi.fn>;

  function configurar(
    metodoSincronizacion: 'github' | 'google' | null,
    opciones: { cuentaGoogle?: string | null; sesionVigente?: boolean } = {},
  ) {
    obtenerAjustes = vi.fn().mockResolvedValue({
      metodoSincronizacion,
      cuentaGoogle:
        opciones.cuentaGoogle !== undefined
          ? opciones.cuentaGoogle
          : metodoSincronizacion === 'google'
            ? 'raquel@example.com'
            : null,
    });
    sincronizar = vi.fn();
    restaurarSesion = vi.fn().mockResolvedValue(opciones.sesionVigente ?? true);
    navegar = vi.fn().mockResolvedValue(true);
    mostrarExito = vi.fn();
    mostrarError = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: AjustesRepositoryPort, useValue: { obtener: obtenerAjustes } },
        { provide: GoogleAutorizacionPort, useValue: { restaurarSesion } },
        { provide: SincronizarUseCase, useValue: { sincronizar } },
        { provide: Router, useValue: { navigateByUrl: navegar } },
        { provide: MensajeFeedbackService, useValue: { mostrarExito, mostrarError } },
      ],
    });
  }

  beforeEach(() => TestBed.resetTestingModule());

  it('sin método activo no inicia ninguna sincronización', async () => {
    configurar(null);

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(sincronizar).not.toHaveBeenCalled();
    expect(mostrarExito).not.toHaveBeenCalled();
    expect(mostrarError).not.toHaveBeenCalled();
    expect(restaurarSesion).not.toHaveBeenCalled();
  });

  it.each(['github', 'google'] as const)('sincroniza al iniciar con el método %s activo', async (metodo) => {
    configurar(metodo);
    sincronizar.mockResolvedValue({ tipo: 'completada', accion: 'nada' });

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(sincronizar).toHaveBeenCalledOnce();
    expect(mostrarExito).toHaveBeenCalledWith('Sincronización automática completada.');
    expect(mostrarError).not.toHaveBeenCalled();
    if (metodo === 'google') {
      expect(restaurarSesion).toHaveBeenCalledWith('raquel@example.com');
    } else {
      expect(restaurarSesion).not.toHaveBeenCalled();
    }
  });

  it('con Google activo y sin sesión vigente no abre la ventana de Google solo con el mensaje rápido', async () => {
    configurar('google', { sesionVigente: false });

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(sincronizar).not.toHaveBeenCalled();
    expect(mostrarError).toHaveBeenCalledWith(MENSAJE_RECONEXION);
    expect(navegar).not.toHaveBeenCalled();
  });

  it('sin método activo restaura la cuenta de Google conectada pero no sincroniza ni avisa', async () => {
    configurar(null, { cuentaGoogle: 'raquel@example.com', sesionVigente: false });

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(restaurarSesion).toHaveBeenCalledWith('raquel@example.com');
    expect(sincronizar).not.toHaveBeenCalled();
  });

  it('con GitHub activo restaura la cuenta de Google conectada sin molestar ni preparar la reconexión', async () => {
    configurar('github', { cuentaGoogle: 'raquel@example.com', sesionVigente: false });
    sincronizar.mockResolvedValue({ tipo: 'completada', accion: 'nada' });

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(restaurarSesion).toHaveBeenCalledWith('raquel@example.com');
    expect(sincronizar).toHaveBeenCalledOnce();
  });

  it('si Google rechaza la sesión guardada al sincronizar, ofrece volver a conectar', async () => {
    configurar('google');
    sincronizar.mockRejectedValue(new ErrorAutorizacionGoogle());

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(mostrarError).toHaveBeenCalledWith(MENSAJE_RECONEXION);
  });

  it('no muestra ni resuelve conflictos durante la sincronización de inicio', async () => {
    configurar('google');
    sincronizar.mockResolvedValue({
      tipo: 'conflicto',
      opcionPorDefecto: 'conservar_remoto',
      datosRemotos: {
        version: 1,
        ejercicios: [],
        categorias: [],
        planificaciones: [],
        progresoDiario: [],
      },
      version: 'v-1',
    });

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(navegar).not.toHaveBeenCalled();
    expect(mostrarExito).not.toHaveBeenCalled();
    expect(mostrarError).not.toHaveBeenCalled();
  });

  it('informa los errores de sincronización sin impedir el arranque', async () => {
    configurar('github');
    sincronizar.mockRejectedValue(new Error('No hay conexión.'));

    await TestBed.inject(SincronizarAlIniciarService).ejecutar();

    expect(mostrarError).toHaveBeenCalledWith('No hay conexión.');
  });

  it('mantiene la interfaz bloqueada mientras dura la sincronización inicial, incluso si falla', async () => {
    configurar('github');
    let rechazar!: (error: Error) => void;
    sincronizar.mockReturnValue(new Promise((_resolve, reject) => (rechazar = reject)));
    const servicio = TestBed.inject(SincronizarAlIniciarService);

    expect(servicio.enCurso()).toBe(false);
    const ejecucion = servicio.ejecutar();
    expect(servicio.enCurso()).toBe(true);
    await vi.waitFor(() => expect(sincronizar).toHaveBeenCalled());
    expect(servicio.enCurso()).toBe(true);

    rechazar(new Error('No hay conexión.'));
    await ejecucion;
    expect(servicio.enCurso()).toBe(false);
  });

  it('evita ejecutar dos veces la sincronización de inicio', async () => {
    configurar('github');
    sincronizar.mockResolvedValue({ tipo: 'completada', accion: 'nada' });
    const servicio = TestBed.inject(SincronizarAlIniciarService);

    await servicio.ejecutar();
    await servicio.ejecutar();

    expect(sincronizar).toHaveBeenCalledOnce();
  });
});