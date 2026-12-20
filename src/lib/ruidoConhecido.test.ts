import { ruidoConhecido } from './ruidoConhecido';

describe('ruidoConhecido', () => {
  it('reconhece o React #419 na forma minificada', () => {
    expect(
      ruidoConhecido('Minified React error #419; visit https://react.dev/errors/419 for the full message')
    ).toMatch(/27\/08/);
  });

  it('reconhece a menção curta ao #419', () => {
    expect(ruidoConhecido('Hydration failed (#419) durante a montagem')).not.toBeNull();
  });

  it('não confunde com outro número de erro do React', () => {
    expect(ruidoConhecido('Minified React error #418; visit https://react.dev/errors/418')).toBeNull();
  });

  it('deixa passar erro comum', () => {
    expect(ruidoConhecido('TypeError: undefined is not a function')).toBeNull();
  });
});
