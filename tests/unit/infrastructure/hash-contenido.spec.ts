import { describe, expect, it } from 'vitest';
import { calcularShaBlobGit } from '../../../src/app/infrastructure/sincronizacion/hash-contenido';

describe('calcularShaBlobGit', () => {
  it('coincide con el SHA que calcula Git para el mismo contenido', async () => {
    // printf 'hello\n' | git hash-object --stdin
    expect(await calcularShaBlobGit('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });

  it('cuenta los bytes en UTF-8 y no los caracteres', async () => {
    // printf 'ñ' | git hash-object --stdin
    expect(await calcularShaBlobGit('ñ')).toBe('aa29db9a69df4edb1eabbb5c8c850b813dd4d996');
  });
});
