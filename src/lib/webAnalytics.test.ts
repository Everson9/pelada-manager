import { podeMedir } from './webAnalytics';

describe('podeMedir', () => {
  it('mede visita comum', () => {
    expect(podeMedir('', false)).toBe(true);
    expect(podeMedir('?utm_source=instagram', false)).toBe(true);
  });

  it('não mede quando a URL carrega credencial', () => {
    // Volta do login com Google (PKCE) cai com ?code=<uuid> na barra.
    expect(podeMedir('?code=8b0c1f2e-4a5d-4c6e-9f10-2b3c4d5e6f70', false)).toBe(false);
    expect(podeMedir('?access_token=abc&type=recovery', false)).toBe(false);
    expect(podeMedir('?token=xyz', false)).toBe(false);
    expect(podeMedir('?erro=1&refresh_token=xyz', false)).toBe(false);
  });

  it('não injeta duas vezes', () => {
    expect(podeMedir('', true)).toBe(false);
  });
});
