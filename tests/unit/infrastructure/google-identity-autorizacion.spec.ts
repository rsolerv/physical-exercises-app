import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import {
  GOOGLE_CLIENT_ID_CONFIG,
  GOOGLE_DRIVE_APP_DATA_SCOPE,
} from '../../../src/app/infrastructure/google-drive-sync/google-drive.config';
import {
  GoogleIdentityCargador,
  type GoogleIdentityApi,
} from '../../../src/app/infrastructure/google-drive-sync/google-identity.cargador';
import { GoogleIdentityAutorizacion } from '../../../src/app/infrastructure/google-drive-sync/google-identity-autorizacion';
import {
  SesionGoogleRepositoryPort,
  type SesionGoogleGuardada,
} from '../../../src/app/application/ports/sesion-google-repository.port';
import {
  ErrorAutorizacionGoogle,
  ErrorConexionCancelada,
  ErrorRedSincronizacion,
  ErrorVentanaBloqueada,
} from '../../../src/app/domain/errores/errores-dominio';

function crearApiGoogle(opciones: {
  respuesta?: Record<string, unknown>;
  errorVentana?: string;
  token?: string;
  expiraEn?: string;
  permisoConcedido?: boolean;
} = {}): {
  api: GoogleIdentityApi;
  initTokenClient: ReturnType<typeof vi.fn>;
  requestAccessToken: ReturnType<typeof vi.fn>;
  revoke: ReturnType<typeof vi.fn>;
  hasGrantedAllScopes: ReturnType<typeof vi.fn>;
} {
  let callback: ((respuesta: Record<string, unknown>) => void) | undefined;
  let errorCallback: ((error: { type: string }) => void) | undefined;
  const requestAccessToken = vi.fn(() => {
    if (opciones.errorVentana) {
      errorCallback?.({ type: opciones.errorVentana });
      return;
    }
    callback?.(
      opciones.respuesta ?? {
        access_token: opciones.token ?? 'token-en-memoria',
        expires_in: opciones.expiraEn ?? '3600',
        scope: GOOGLE_DRIVE_APP_DATA_SCOPE,
      },
    );
  });
  const initTokenClient = vi.fn((configuracion: {
    callback: (respuesta: Record<string, unknown>) => void;
    error_callback: (error: { type: string }) => void;
  }) => {
    callback = configuracion.callback;
    errorCallback = configuracion.error_callback;
    return { requestAccessToken };
  });
  const revoke = vi.fn();
  const hasGrantedAllScopes = vi.fn(() => opciones.permisoConcedido ?? true);
  return {
    api: {
      accounts: {
        oauth2: {
          initTokenClient,
          hasGrantedAllScopes,
          revoke,
        },
      },
    },
    initTokenClient,
    requestAccessToken,
    revoke,
    hasGrantedAllScopes,
  };
}

describe('GoogleIdentityAutorizacion', () => {
  const URL_ABOUT = 'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)';
  let http: HttpTestingController;
  let cargar: ReturnType<typeof vi.fn>;
  let autorizado: GoogleIdentityAutorizacion;
  let almacenLocal: Storage;
  let almacenSesion: Storage;
  let sesionGuardada: SesionGoogleGuardada | null;
  let repositorioSesion: {
    obtener: ReturnType<typeof vi.fn>;
    guardar: ReturnType<typeof vi.fn>;
    olvidar: ReturnType<typeof vi.fn>;
  };

  function configurar(api: GoogleIdentityApi, clientId = 'cliente-publico.apps.googleusercontent.com') {
    cargar = vi.fn().mockResolvedValue(api);
    repositorioSesion = {
      obtener: vi.fn(async () => sesionGuardada),
      guardar: vi.fn(async (sesion: SesionGoogleGuardada) => {
        sesionGuardada = sesion;
      }),
      olvidar: vi.fn(async () => {
        sesionGuardada = null;
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        GoogleIdentityAutorizacion,
        { provide: GoogleIdentityCargador, useValue: { cargar } },
        { provide: GOOGLE_CLIENT_ID_CONFIG, useValue: clientId },
        { provide: SesionGoogleRepositoryPort, useValue: repositorioSesion },
      ],
    });
    autorizado = TestBed.inject(GoogleIdentityAutorizacion);
    http = TestBed.inject(HttpTestingController);
  }

  async function conectarComo(google: ReturnType<typeof crearApiGoogle>, correo = 'raquel@example.com') {
    const conexion = autorizado.conectar();
    await vi.waitFor(() => expect(google.initTokenClient).toHaveBeenCalledOnce());
    http.expectOne(URL_ABOUT).flush({ user: { emailAddress: correo } });
    await conexion;
  }

  function guardarSesion(correo: string, minutosRestantes: number, tokenAcceso = 'token-guardado') {
    sesionGuardada = { correo, tokenAcceso, caducaEn: new Date(Date.now() + minutosRestantes * 60_000) };
  }

  beforeEach(() => {
    sesionGuardada = null;
    almacenLocal = window.localStorage;
    almacenSesion = window.sessionStorage;
    almacenLocal.clear();
    almacenSesion.clear();
  });

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      TestBed.resetTestingModule();
      window.localStorage.clear();
      window.sessionStorage.clear();
      vi.restoreAllMocks();
    }
  });

  it('no carga Google hasta llamar a conectar y solicita el permiso mínimo', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    expect(cargar).not.toHaveBeenCalled();

    const conexion = autorizado.conectar();
    await vi.waitFor(() => expect(google.initTokenClient).toHaveBeenCalledOnce());
    expect(cargar).toHaveBeenCalledOnce();
    expect(google.initTokenClient).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: 'cliente-publico.apps.googleusercontent.com',
        scope: GOOGLE_DRIVE_APP_DATA_SCOPE,
      }),
    );
    expect(google.hasGrantedAllScopes).toHaveBeenCalledWith(
      expect.objectContaining({ access_token: 'token-en-memoria' }),
      GOOGLE_DRIVE_APP_DATA_SCOPE,
    );
    http.expectOne(
      (request) =>
        request.method === 'GET' &&
        request.url === 'https://www.googleapis.com/drive/v3/about' &&
        request.params.get('fields') === 'user(displayName,emailAddress)',
    ).flush({ user: { displayName: 'Raquel', emailAddress: 'raquel@example.com' } });

    await expect(conexion).resolves.toEqual({ correo: 'raquel@example.com', nombre: 'Raquel' });
  });

  it('guarda la sesión de la cuenta conectada solo en SQLite y devuelve el token vigente', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    const abrirIndexedDb = typeof indexedDB === 'undefined' ? null : vi.spyOn(indexedDB, 'open');
    await conectarComo(google);

    await expect(autorizado.obtenerTokenAcceso()).resolves.toBe('token-en-memoria');
    expect(repositorioSesion.guardar).toHaveBeenCalledWith({
      correo: 'raquel@example.com',
      tokenAcceso: 'token-en-memoria',
      caducaEn: expect.any(Date),
    });
    expect(sesionGuardada!.caducaEn.getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(almacenLocal.getItem('token-en-memoria')).toBeNull();
    expect(almacenSesion.getItem('token-en-memoria')).toBeNull();
    if (abrirIndexedDb) expect(abrirIndexedDb).not.toHaveBeenCalled();
    expect(google.requestAccessToken).toHaveBeenCalledOnce();
  });

  it('la conexión no falla si no se puede guardar la sesión', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    repositorioSesion.guardar.mockRejectedValueOnce(new Error('sqlite'));

    await conectarComo(google);

    await expect(autorizado.obtenerTokenAcceso()).resolves.toBe('token-en-memoria');
  });

  it('cancela la conexión cuando Google no concede el permiso completo', async () => {
    const google = crearApiGoogle({ permisoConcedido: false });
    configurar(google.api);

    await expect(autorizado.conectar()).rejects.toBeInstanceOf(ErrorConexionCancelada);
    expect(http.match(() => true)).toHaveLength(0);
  });

  it('traduce una ventana cerrada a conexión cancelada', async () => {
    const google = crearApiGoogle({ respuesta: { error: 'popup_closed' } });
    configurar(google.api);

    await expect(autorizado.conectar()).rejects.toBeInstanceOf(ErrorConexionCancelada);
  });

  it('traduce un permiso denegado a conexión cancelada', async () => {
    const google = crearApiGoogle({ respuesta: { error: 'access_denied' } });
    configurar(google.api);

    await expect(autorizado.conectar()).rejects.toBeInstanceOf(ErrorConexionCancelada);
  });

  it('traduce la ventana emergente bloqueada', async () => {
    const google = crearApiGoogle({ errorVentana: 'popup_failed_to_open' });
    configurar(google.api);

    await expect(autorizado.conectar()).rejects.toBeInstanceOf(ErrorVentanaBloqueada);
  });

  it('traduce el fallo del cargador y rechaza un identificador vacío', async () => {
    configurar(crearApiGoogle().api);
    cargar.mockRejectedValueOnce(new Error('network'));
    await expect(autorizado.conectar()).rejects.toBeInstanceOf(ErrorRedSincronizacion);

    TestBed.resetTestingModule();
    configurar(crearApiGoogle().api, '');
    await expect(autorizado.conectar()).rejects.toBeInstanceOf(ErrorAutorizacionGoogle);
    expect(cargar).not.toHaveBeenCalled();
  });

  it('renueva el token caducado en el gesto del usuario con prompt vacío, login_hint y comprobando la cuenta', async () => {
    const google = crearApiGoogle({ expiraEn: '1' });
    configurar(google.api);
    await conectarComo(google);
    google.requestAccessToken.mockClear();

    const renovacion = autorizado.obtenerTokenAcceso();
    await vi.waitFor(() => expect(google.requestAccessToken).toHaveBeenCalledOnce());
    http.expectOne(URL_ABOUT).flush({ user: { emailAddress: 'Raquel@Example.com' } });

    await expect(renovacion).resolves.toBe('token-en-memoria');
    expect(google.initTokenClient).toHaveBeenLastCalledWith(
      expect.objectContaining({ login_hint: 'raquel@example.com' }),
    );
    expect(google.requestAccessToken).toHaveBeenLastCalledWith({ prompt: '' });
    expect(repositorioSesion.guardar).toHaveBeenCalledTimes(2);
  });

  it('al reabrir reutiliza la sesión guardada vigente sin cargar Google ni abrir ventana', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    guardarSesion('Raquel@Example.com', 30);

    await expect(autorizado.restaurarSesion('raquel@example.com')).resolves.toBe(true);
    await expect(autorizado.obtenerTokenAcceso()).resolves.toBe('token-guardado');

    expect(cargar).not.toHaveBeenCalled();
    expect(google.requestAccessToken).not.toHaveBeenCalled();
    expect(repositorioSesion.olvidar).not.toHaveBeenCalled();
  });

  it.each([
    { caso: 'caducada', correo: 'raquel@example.com', minutos: -5 },
    { caso: 'a punto de caducar', correo: 'raquel@example.com', minutos: 0.5 },
    { caso: 'de otra cuenta', correo: 'otra@example.com', minutos: 30 },
  ])('al reabrir descarta la sesión guardada $caso sin abrir ventana', async ({ correo, minutos }) => {
    const google = crearApiGoogle();
    configurar(google.api);
    guardarSesion(correo, minutos);

    await expect(autorizado.restaurarSesion('raquel@example.com')).resolves.toBe(false);

    expect(repositorioSesion.olvidar).toHaveBeenCalledOnce();
    expect(cargar).not.toHaveBeenCalled();
    expect(google.requestAccessToken).not.toHaveBeenCalled();
  });

  it('al reabrir sin sesión guardada no abre ventana hasta que se pide el token', async () => {
    const google = crearApiGoogle();
    configurar(google.api);

    await expect(autorizado.restaurarSesion('raquel@example.com')).resolves.toBe(false);
    expect(google.requestAccessToken).not.toHaveBeenCalled();

    const renovacion = autorizado.obtenerTokenAcceso();
    await vi.waitFor(() => expect(google.requestAccessToken).toHaveBeenCalledOnce());
    http.expectOne(URL_ABOUT).flush({ user: { emailAddress: 'raquel@example.com' } });

    await expect(renovacion).resolves.toBe('token-en-memoria');
    expect(google.initTokenClient).toHaveBeenCalledWith(
      expect.objectContaining({ login_hint: 'raquel@example.com' }),
    );
    expect(google.requestAccessToken).toHaveBeenCalledWith({ prompt: '' });
    expect(sesionGuardada).toMatchObject({ correo: 'raquel@example.com', tokenAcceso: 'token-en-memoria' });
  });

  it('un fallo al leer la sesión guardada se trata como sesión no vigente', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    repositorioSesion.obtener.mockRejectedValueOnce(new Error('sqlite'));

    await expect(autorizado.restaurarSesion('raquel@example.com')).resolves.toBe(false);
  });

  it('rechaza la renovación si en la ventana de Google se elige otra cuenta', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    await autorizado.restaurarSesion('raquel@example.com');

    const renovacion = autorizado.obtenerTokenAcceso();
    await vi.waitFor(() => expect(google.requestAccessToken).toHaveBeenCalledOnce());
    http.expectOne(URL_ABOUT).flush({ user: { emailAddress: 'otra@example.com' } });

    await expect(renovacion).rejects.toBeInstanceOf(ErrorAutorizacionGoogle);
    expect(sesionGuardada).toBeNull();
    expect(repositorioSesion.guardar).not.toHaveBeenCalled();
  });

  it('conserva el aviso de ventana bloqueada al renovar', async () => {
    const google = crearApiGoogle({ errorVentana: 'popup_failed_to_open' });
    configurar(google.api);
    await autorizado.restaurarSesion('raquel@example.com');

    await expect(autorizado.obtenerTokenAcceso()).rejects.toBeInstanceOf(ErrorVentanaBloqueada);
  });

  it('traduce el fallo al renovar el token a ErrorAutorizacionGoogle', async () => {
    const google = crearApiGoogle({ expiraEn: '1' });
    configurar(google.api);
    await conectarComo(google);
    google.requestAccessToken.mockImplementationOnce(() => {
      throw new Error('popup');
    });

    await expect(autorizado.obtenerTokenAcceso()).rejects.toBeInstanceOf(ErrorAutorizacionGoogle);
  });

  it('descartarTokenAcceso olvida el token en memoria y el guardado', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    await conectarComo(google);

    await autorizado.descartarTokenAcceso();

    expect(sesionGuardada).toBeNull();
    const renovacion = autorizado.obtenerTokenAcceso();
    await vi.waitFor(() => expect(google.requestAccessToken).toHaveBeenCalledTimes(2));
    http.expectOne(URL_ABOUT).flush({ user: { emailAddress: 'raquel@example.com' } });
    await expect(renovacion).resolves.toBe('token-en-memoria');
  });

  it('al desconectar descarta el token guardado y trata la revocación como mejor esfuerzo', async () => {
    const google = crearApiGoogle();
    configurar(google.api);
    await conectarComo(google);
    google.revoke.mockImplementation(() => {
      throw new Error('network');
    });

    await expect(autorizado.desconectar()).resolves.toBeUndefined();
    await expect(autorizado.obtenerTokenAcceso()).rejects.toBeInstanceOf(ErrorAutorizacionGoogle);
    expect(google.revoke).toHaveBeenCalledWith('token-en-memoria', expect.any(Function));
    expect(sesionGuardada).toBeNull();
  });
});