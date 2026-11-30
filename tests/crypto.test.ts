import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, pepperedHash, randomToken, safeEqual, sha256Hex } from '@/lib/crypto';

const key = Buffer.alloc(32, 7);

describe('crypto', () => {
  it('cifra y descifra (ida y vuelta)', () => {
    const secret = 'refresh-token-ñ-😀';
    const enc = encrypt(secret, 'google:refresh', key);
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain(secret);
    expect(decrypt(enc, 'google:refresh', key)).toBe(secret);
  });
  it('produce un cifrado distinto cada vez (IV aleatorio)', () => {
    expect(encrypt('x', 'ctx', key)).not.toBe(encrypt('x', 'ctx', key));
  });
  it('detecta manipulación del texto cifrado', () => {
    const [v, iv, tag, data] = encrypt('hola', 'ctx', key).split('.');
    const tampered = [v, iv, tag, Buffer.from('otra-cosa').toString('base64url')].join('.');
    expect(() => decrypt(tampered, 'ctx', key)).toThrow();
    expect(data).toBeTruthy();
  });
  it('no permite reutilizar un cifrado en otro contexto', () => {
    expect(() => decrypt(encrypt('hola', 'cancel_token', key), 'google:refresh', key)).toThrow();
  });
  it('falla con una clave incorrecta', () => {
    expect(() => decrypt(encrypt('hola', 'ctx', key), 'ctx', Buffer.alloc(32, 9))).toThrow();
  });
  it('genera tokens aleatorios largos y únicos', () => {
    const a = randomToken();
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(a).not.toBe(randomToken());
    expect(sha256Hex(a)).toHaveLength(64);
  });
  it('compara en tiempo constante', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
  it('hash con pepper no revela el valor', () => {
    expect(pepperedHash('1.2.3.4')).not.toContain('1.2.3.4');
    expect(pepperedHash('1.2.3.4')).toBe(pepperedHash('1.2.3.4'));
  });
});
