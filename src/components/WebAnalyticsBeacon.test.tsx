/**
 * @jest-environment jsdom
 */
import { act, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { WebAnalyticsBeacon } from './WebAnalyticsBeacon';

// A guarda que importa não é a rota, é a sessão: política e termos abrem PELO
// app, com sessão viva, e a política de privacidade promete que ali dentro não
// há medição de terceiro. Sem este teste, a regra vive só no julgamento de quem
// leu o componente.
const auth = { session: null as unknown, loaded: true };
jest.mock('@/src/state/AuthContext', () => ({ useAuth: () => auth }));

function beaconNoDocumento() {
  return Boolean(document.querySelector('script[data-cf-beacon]'));
}

// O beacon entra por efeito, não por render: assertar logo depois de `render`
// lê o documento antes de o efeito rodar e passa verde por engano.
async function montar() {
  render(<WebAnalyticsBeacon />);
  await act(async () => {});
}

describe('WebAnalyticsBeacon', () => {
  const plataformaOriginal = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    document.head.innerHTML = '';
    auth.session = null;
    auth.loaded = true;
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: plataformaOriginal, configurable: true });
  });

  it('mede visitante deslogado', async () => {
    render(<WebAnalyticsBeacon />);
    await waitFor(() => expect(beaconNoDocumento()).toBe(true));
  });

  it('não segue medindo quando o app navega sem recarregar', async () => {
    render(<WebAnalyticsBeacon />);
    await waitFor(() => expect(beaconNoDocumento()).toBe(true));
    // Entrar no app não recarrega a página: sem isto o beacon continuaria
    // reportando as telas de dentro, que a política diz não medir.
    const config = JSON.parse(document.querySelector('script[data-cf-beacon]')!.getAttribute('data-cf-beacon')!);
    expect(config.spa).toBe(false);
  });

  it('não mede quem está logado', async () => {
    auth.session = { user: { id: 'abc' } };
    await montar();
    expect(beaconNoDocumento()).toBe(false);
  });

  it('não mede antes de saber se há sessão', async () => {
    auth.loaded = false;
    await montar();
    expect(beaconNoDocumento()).toBe(false);
  });

  it('não mede no aparelho', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    await montar();
    expect(beaconNoDocumento()).toBe(false);
  });
});
