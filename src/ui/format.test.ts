import { describe, expect, it } from 'vitest';
import { formatPrice, priceDecimals } from './format';

describe('Formato de precios', () => {
  it('no reduce a cero los precios muy pequeños', () => {
    expect(formatPrice(0.0000032119)).toBe('0,0000032119');
    expect(formatPrice(0.00259)).toBe('0,002590');
  });

  it('mantiene el formato del resto', () => {
    expect(formatPrice(0.28036)).toBe('0,28036');
    expect(formatPrice(1568.42)).toBe('1568,4');
  });

  it('ajusta los decimales del eje a la magnitud', () => {
    expect(priceDecimals(51237)).toBe(2);
    expect(priceDecimals(1.5)).toBe(4);
    expect(priceDecimals(0.28036)).toBe(5);
    expect(priceDecimals(0.0000032119)).toBe(10);
  });
});
