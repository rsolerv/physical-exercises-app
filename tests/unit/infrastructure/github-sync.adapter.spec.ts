import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { GithubSyncAdapter } from '../../../src/app/infrastructure/github-sync/github-sync.adapter';
import { calcularShaBlobGit } from '../../../src/app/infrastructure/sincronizacion/hash-contenido';
import {
  ErrorAutenticacionGitHub,
  ErrorConflictoRemoto,
  ErrorRedSincronizacion,
  ErrorValidacion,
} from '../../../src/app/domain/errores/errores-dominio';
import type { ExportacionJSON, ImagenArchivoJSON } from '../../../src/app/application/ports/github-sync.port';

const CREDENCIALES = { tokenPAT: 'token-secreto', repositorio: 'owner/data-physical-exercises' };

const DATOS_VACIOS: ExportacionJSON = { version: 1, ejercicios: [], categorias: [], planificaciones: [], progresoDiario: [] };

function aBase64(texto: string): string {
  return btoa(unescape(encodeURIComponent(texto)));
}

/** Da tiempo a que se resuelvan las promesas encadenadas de `firstValueFrom` entre dos peticiones HTTP consecutivas. */
function flushMicrotareas(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const URL_CONTENIDOS = 'https://api.github.com/repos/owner/data-physical-exercises/contents';

/** Espera a que llegue una petición que depende de un cálculo asíncrono previo (p. ej. el SHA del contenido). */
async function esperarSolicitud(url: string): Promise<TestRequest> {
  const httpMock = TestBed.inject(HttpTestingController);
  for (let intento = 0; intento < 200; intento++) {
    const [solicitud] = httpMock.match(url);
    if (solicitud) return solicitud;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`No ha llegado la petición a ${url}.`);
}

describe('GithubSyncAdapter', () => {
  let adapter: GithubSyncAdapter;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    adapter = TestBed.inject(GithubSyncAdapter);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('leerRemoto() devuelve los datos y el SHA cuando el repositorio ya tiene datos.json', async () => {
    const promesa = adapter.leerRemoto(CREDENCIALES);

    const peticion = httpMock.expectOne(
      'https://api.github.com/repos/owner/data-physical-exercises/contents/datos.json'
    );
    expect(peticion.request.headers.get('Authorization')).toBe('Bearer token-secreto');
    peticion.flush({ content: aBase64(JSON.stringify(DATOS_VACIOS)), sha: 'sha-1' });

    const resultado = await promesa;
    expect(resultado).toEqual({ existe: true, datos: DATOS_VACIOS, sha: 'sha-1' });
  });

  it('leerRemoto() descarga datos.json por la API de blobs cuando GitHub omite su contenido codificado', async () => {
    const promesa = adapter.leerRemoto(CREDENCIALES);

    const respuestaMetadatos = httpMock.expectOne(
      'https://api.github.com/repos/owner/data-physical-exercises/contents/datos.json'
    );
    respuestaMetadatos.flush({ content: '', encoding: 'none', sha: 'sha-grande' });
    await flushMicrotareas();

    const respuestaBlob = httpMock.expectOne(
      'https://api.github.com/repos/owner/data-physical-exercises/git/blobs/sha-grande'
    );
    respuestaBlob.flush({ content: aBase64(JSON.stringify(DATOS_VACIOS)), encoding: 'base64', sha: 'sha-grande' });

    await expect(promesa).resolves.toEqual({ existe: true, datos: DATOS_VACIOS, sha: 'sha-grande' });
  });

  it('leerRemoto() devuelve { existe: false } cuando el repositorio no tiene datos.json todavía', async () => {
    const promesa = adapter.leerRemoto(CREDENCIALES);

    const peticion = httpMock.expectOne('https://api.github.com/repos/owner/data-physical-exercises/contents/datos.json');
    peticion.flush({ message: 'Not Found' }, { status: 404, statusText: 'Not Found' });

    const resultado = await promesa;
    expect(resultado).toEqual({ existe: false });
  });

  it('escribirRemoto() omite las imágenes con el mismo SHA de contenido, actualiza las cambiadas y borra las huérfanas', async () => {
    const igual: ImagenArchivoJSON = { id: 'img-1', nombreArchivo: 'foto.png', tipoMime: 'image/png', contenidoBase64: 'QUJD' };
    const cambiada: ImagenArchivoJSON = { id: 'img-2', nombreArchivo: 'otra.png', tipoMime: 'image/png', contenidoBase64: 'REVG' };
    const promesa = adapter.escribirRemoto(CREDENCIALES, DATOS_VACIOS, [igual, cambiada], 'sha-anterior');

    const listado = httpMock.expectOne(`${URL_CONTENIDOS}/imagenes`);
    expect(listado.request.method).toBe('GET');
    listado.flush([
      { name: 'img-1.json', sha: await calcularShaBlobGit(JSON.stringify(igual)), type: 'file' },
      { name: 'img-2.json', sha: 'sha-imagen-anterior', type: 'file' },
      { name: 'huerfana.json', sha: 'sha-huerfana', type: 'file' },
    ]);

    const peticionImagen = await esperarSolicitud(`${URL_CONTENIDOS}/imagenes/img-2.json`);
    expect(peticionImagen.request.method).toBe('PUT');
    expect(peticionImagen.request.body.sha).toBe('sha-imagen-anterior');
    peticionImagen.flush({ content: { sha: 'sha-imagen' } });

    const peticionDatos = await esperarSolicitud(`${URL_CONTENIDOS}/datos.json`);
    expect(peticionDatos.request.method).toBe('PUT');
    expect(peticionDatos.request.body.sha).toBe('sha-anterior');
    peticionDatos.flush({ content: { sha: 'sha-nuevo' } });

    const borrado = await esperarSolicitud(`${URL_CONTENIDOS}/imagenes/huerfana.json`);
    expect(borrado.request.method).toBe('DELETE');
    expect(borrado.request.body).toEqual({ message: 'Eliminar imagenes/huerfana.json', sha: 'sha-huerfana' });
    borrado.flush({ commit: {} });

    await expect(promesa).resolves.toEqual({ shaNuevo: 'sha-nuevo' });
    expect(httpMock.match(`${URL_CONTENIDOS}/imagenes/img-1.json`)).toHaveLength(0);
  });

  it('escribirRemoto() crea una imagen nueva sin SHA cuando la carpeta de imágenes todavía no existe', async () => {
    const imagen: ImagenArchivoJSON = { id: 'img-nueva', nombreArchivo: 'foto.png', tipoMime: 'image/png', contenidoBase64: 'QUJD' };
    const promesa = adapter.escribirRemoto(CREDENCIALES, DATOS_VACIOS, [imagen], null);

    httpMock.expectOne(`${URL_CONTENIDOS}/imagenes`).flush({ message: 'Not Found' }, { status: 404, statusText: 'Not Found' });

    const peticionImagen = await esperarSolicitud(`${URL_CONTENIDOS}/imagenes/img-nueva.json`);
    expect(peticionImagen.request.method).toBe('PUT');
    expect(peticionImagen.request.body.sha).toBeUndefined();
    peticionImagen.flush({ content: { sha: 'sha-imagen-nueva' } });

    const peticionDatos = await esperarSolicitud(`${URL_CONTENIDOS}/datos.json`);
    peticionDatos.flush({ content: { sha: 'sha-nuevo' } });
    await expect(promesa).resolves.toEqual({ shaNuevo: 'sha-nuevo' });
  });

  it('escribirRemoto() da por completada la escritura aunque falle el borrado de una imagen huérfana', async () => {
    const promesa = adapter.escribirRemoto(CREDENCIALES, DATOS_VACIOS, [], 'sha-anterior');

    httpMock.expectOne(`${URL_CONTENIDOS}/imagenes`).flush([{ name: 'huerfana.json', sha: 'sha-huerfana', type: 'file' }]);
    (await esperarSolicitud(`${URL_CONTENIDOS}/datos.json`)).flush({ content: { sha: 'sha-nuevo' } });
    (await esperarSolicitud(`${URL_CONTENIDOS}/imagenes/huerfana.json`))
      .flush({ message: 'Conflict' }, { status: 409, statusText: 'Conflict' });

    await expect(promesa).resolves.toEqual({ shaNuevo: 'sha-nuevo' });
  });

  it('leerImagen() descarga y parsea un documento imagenes/<id>.json', async () => {
    const imagen: ImagenArchivoJSON = { id: 'img-1', nombreArchivo: 'foto.png', tipoMime: 'image/png', contenidoBase64: 'QUJD' };
    const promesa = adapter.leerImagen(CREDENCIALES, 'imagenes/img-1.json');

    const peticion = httpMock.expectOne('https://api.github.com/repos/owner/data-physical-exercises/contents/imagenes/img-1.json');
    peticion.flush({ content: aBase64(JSON.stringify(imagen)) });

    const resultado = await promesa;
    expect(resultado).toEqual(imagen);
  });

  it('leerImagen() descarga por la API de blobs una imagen de más de 1 MB cuando GitHub omite su contenido', async () => {
    const imagen: ImagenArchivoJSON = { id: 'img-1', nombreArchivo: 'foto.png', tipoMime: 'image/png', contenidoBase64: 'QUJD' };
    const promesa = adapter.leerImagen(CREDENCIALES, 'imagenes/img-1.json');

    const respuestaMetadatos = httpMock.expectOne(
      'https://api.github.com/repos/owner/data-physical-exercises/contents/imagenes/img-1.json'
    );
    respuestaMetadatos.flush({ content: '', encoding: 'none', sha: 'sha-imagen' });
    await flushMicrotareas();

    const respuestaBlob = httpMock.expectOne(
      'https://api.github.com/repos/owner/data-physical-exercises/git/blobs/sha-imagen'
    );
    expect(respuestaBlob.request.method).toBe('GET');
    expect(respuestaBlob.request.headers.get('Authorization')).toContain('token-secreto');
    respuestaBlob.flush({ content: aBase64(JSON.stringify(imagen)), encoding: 'base64', sha: 'sha-imagen' });

    await expect(promesa).resolves.toEqual(imagen);
  });

  it('leerImagen() decodifica contenido Base64 con saltos de línea, como lo devuelve la API de blobs', async () => {
    const imagen: ImagenArchivoJSON = { id: 'img-1', nombreArchivo: 'foto.png', tipoMime: 'image/png', contenidoBase64: 'A'.repeat(5000) };
    const promesa = adapter.leerImagen(CREDENCIALES, 'imagenes/img-1.json');

    httpMock
      .expectOne('https://api.github.com/repos/owner/data-physical-exercises/contents/imagenes/img-1.json')
      .flush({ content: '', encoding: 'none', sha: 'sha-imagen' });
    await flushMicrotareas();

    const base64ConSaltos = aBase64(JSON.stringify(imagen)).replace(/(.{60})/g, '$1\n');
    httpMock
      .expectOne('https://api.github.com/repos/owner/data-physical-exercises/git/blobs/sha-imagen')
      .flush({ content: base64ConSaltos, encoding: 'base64', sha: 'sha-imagen' });

    await expect(promesa).resolves.toEqual(imagen);
  });

  it('leerImagen() rechaza un documento remoto que no contiene contenidoBase64', async () => {
    const promesa = adapter.leerImagen(CREDENCIALES, 'imagenes/img-1.json');
    const peticion = httpMock.expectOne(
      'https://api.github.com/repos/owner/data-physical-exercises/contents/imagenes/img-1.json'
    );
    peticion.flush({ content: aBase64(JSON.stringify({ id: 'img-1' })), sha: 'sha-imagen' });

    await expect(promesa).rejects.toThrow(ErrorValidacion);
    await expect(promesa).rejects.toThrow(
      'El documento remoto «imagenes/img-1.json» no contiene una imagen con formato válido.'
    );
  });

  it('lanza ErrorConflictoRemoto si el SHA remoto cambió al escribir', async () => {
    const promesa = adapter.escribirRemoto(CREDENCIALES, DATOS_VACIOS, [], 'sha-antiguo');
    const esperacion = expect(promesa).rejects.toThrow(ErrorConflictoRemoto);

    httpMock.expectOne(`${URL_CONTENIDOS}/imagenes`).flush([]);
    const peticion = await esperarSolicitud(`${URL_CONTENIDOS}/datos.json`);
    peticion.flush({ message: 'Conflict' }, { status: 409, statusText: 'Conflict' });

    await esperacion;
  });

  it('lanza ErrorRedSincronizacion si no hay conexión (CL4, FR-032)', async () => {
    const promesa = adapter.leerRemoto(CREDENCIALES);
    const esperacion = expect(promesa).rejects.toThrow(ErrorRedSincronizacion);

    const peticion = httpMock.expectOne('https://api.github.com/repos/owner/data-physical-exercises/contents/datos.json');
    peticion.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

    await esperacion;
  });

  it('lanza ErrorAutenticacionGitHub si el token es inválido (401)', async () => {
    const promesa = adapter.leerRemoto(CREDENCIALES);
    const esperacion = expect(promesa).rejects.toThrow(ErrorAutenticacionGitHub);

    const peticion = httpMock.expectOne('https://api.github.com/repos/owner/data-physical-exercises/contents/datos.json');
    peticion.flush({ message: 'Bad credentials' }, { status: 401, statusText: 'Unauthorized' });

    await esperacion;
  });

  it('lanza ErrorAutenticacionGitHub si el token no tiene permisos suficientes (403)', async () => {
    const promesa = adapter.leerRemoto(CREDENCIALES);
    const esperacion = expect(promesa).rejects.toThrow(ErrorAutenticacionGitHub);

    const peticion = httpMock.expectOne('https://api.github.com/repos/owner/data-physical-exercises/contents/datos.json');
    peticion.flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });

    await esperacion;
  });

  it('el token solo se envía en la cabecera de autorización, nunca en el cuerpo de la petición', async () => {
    const promesa = adapter.escribirRemoto(CREDENCIALES, DATOS_VACIOS, [], null);

    httpMock.expectOne(`${URL_CONTENIDOS}/imagenes`).flush([]);
    const peticion = await esperarSolicitud(`${URL_CONTENIDOS}/datos.json`);
    expect(JSON.stringify(peticion.request.body)).not.toContain('token-secreto');
    expect(peticion.request.headers.get('Authorization')).toBe('Bearer token-secreto');
    peticion.flush({ content: { sha: 'sha-nuevo' } });

    await promesa;
  });
});
