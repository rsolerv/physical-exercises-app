import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SqliteConexionService } from '../../../src/app/infrastructure/persistencia-sqlite/sqlite-conexion.service';
import { AjustesRepositorySqlite } from '../../../src/app/infrastructure/persistencia-sqlite/ajustes-repository.sqlite';
import { SesionGoogleRepositorySqlite } from '../../../src/app/infrastructure/persistencia-sqlite/sesion-google-repository.sqlite';

describe('SesionGoogleRepositorySqlite', () => {
  let conexion: SqliteConexionService;
  let repositorio: SesionGoogleRepositorySqlite;
  let ajustes: AjustesRepositorySqlite;
  const caducaEn = new Date('2026-12-10T18:30:00.000Z');

  beforeEach(async () => {
    conexion = new SqliteConexionService();
    await conexion.inicializar({ forzarEnMemoria: true });
    TestBed.configureTestingModule({
      providers: [{ provide: SqliteConexionService, useValue: conexion }],
    });
    repositorio = TestBed.inject(SesionGoogleRepositorySqlite);
    ajustes = TestBed.inject(AjustesRepositorySqlite);
  });

  it('no hay sesión guardada por defecto', async () => {
    await expect(repositorio.obtener()).resolves.toBeNull();
  });

  it('guarda, lee y olvida la sesión temporal de Google', async () => {
    await repositorio.guardar({ correo: 'raquel@example.com', tokenAcceso: 'token-google', caducaEn });

    await expect(repositorio.obtener()).resolves.toEqual({
      correo: 'raquel@example.com',
      tokenAcceso: 'token-google',
      caducaEn,
    });

    await repositorio.olvidar();
    await expect(repositorio.obtener()).resolves.toBeNull();
  });

  it('trata una sesión ilegible o incompleta como inexistente', async () => {
    for (const valor of ['no-es-json', '{"correo":"raquel@example.com"}', '{"correo":"a","tokenAcceso":"b","caducaEn":"fecha"}']) {
      await conexion.ejecutarSinResultado('UPDATE ajustes_aplicacion SET sesion_google = ? WHERE id = 1', [valor]);
      await expect(repositorio.obtener()).resolves.toBeNull();
    }
  });

  it('desconectar Google borra también la sesión guardada (FR-018)', async () => {
    await ajustes.conectarGoogle('raquel@example.com');
    await repositorio.guardar({ correo: 'raquel@example.com', tokenAcceso: 'token-google', caducaEn });

    await ajustes.desconectarGoogle();

    await expect(repositorio.obtener()).resolves.toBeNull();
  });

  it('los ajustes de la aplicación no exponen la sesión de Google', async () => {
    await ajustes.conectarGoogle('raquel@example.com');
    await repositorio.guardar({ correo: 'raquel@example.com', tokenAcceso: 'token-google', caducaEn });

    expect(JSON.stringify(await ajustes.obtener())).not.toContain('token-google');
  });

  it('olvidar las credenciales de GitHub no borra la sesión de Google', async () => {
    await ajustes.guardarCredencialesGitHub('ghp_token', 'owner/datos');
    await repositorio.guardar({ correo: 'raquel@example.com', tokenAcceso: 'token-google', caducaEn });

    await ajustes.olvidarCredencialesGitHub();

    await expect(repositorio.obtener()).resolves.toMatchObject({ tokenAcceso: 'token-google' });
  });
});
