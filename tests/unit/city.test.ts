import { describe, expect, it } from 'vitest';
import { cityOf } from '../../src/lib/city';

const at = (venue_city: string, venue_lat: number, venue_lng: number) => ({ venue_city, venue_lat, venue_lng });

describe('cityOf: venues within 30km join a Doorstep city', () => {
  it('puts nearby towns under the hub', () => {
    expect(cityOf(at('Salford', 53.4707, -2.2963))).toBe('Manchester');
    expect(cityOf(at('Hove', 50.8279, -0.1688))).toBe('Brighton');
    expect(cityOf(at('Paisley', 55.8456, -4.4239))).toBe('Glasgow');
    expect(cityOf(at('Bath', 51.3784, -2.3591))).toBe('Bristol');
  });
  it('picks the nearer hub when two are in reach', () => {
    expect(cityOf(at('Newport', 51.5842, -2.9977))).toBe('Cardiff'); // ~17km from Cardiff, ~29km from Bristol
  });
  it('keeps the venue town outside every hub', () => {
    expect(cityOf(at('Hull', 53.7406, -0.3365))).toBe('Hull');
    expect(cityOf(at('Oxford', 51.752, -1.2577))).toBe('Oxford');
  });
});
