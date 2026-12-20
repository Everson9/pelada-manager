import { StyleSheet, View } from 'react-native';
import { fireEvent, render, within } from '@testing-library/react-native';
import { RankingPodium } from './RankingPodium';
import type { RankedPlayer } from '@/src/state/seasons';

jest.mock('@/src/components/Avatar', () => ({
  Avatar: mockAvatar,
}));

function mockAvatar({ name }: { name: string }) {
  return <View testID={`avatar-${name}`} />;
}

function player(memberId: string, name: string, gols: number, assistencias: number): RankedPlayer {
  return { memberId, name, gols, assistencias, desarmes: 0, defesasDificeis: 0, defesas: 0, dribles: 0, faltas: 0, vitorias: 0, empates: 0, derrotas: 0, jogos: 1, rodadas: 1 };
}

const players = [
  player('jean', 'Jean', 9, 4),
  player('leo', 'Léo', 7, 2),
  player('higor', 'Higor', 5, 1),
];

describe('RankingPodium', () => {
  it('mantém um único jogador no primeiro lugar central sem inventar outros jogadores', async () => {
    const screen = await render(<RankingPodium players={[players[0]]} fotoById={new Map()} />);

    expect(screen.getByTestId('podium-player-1')).toBeTruthy();
    expect(screen.queryByTestId('podium-player-2')).toBeNull();
    expect(screen.queryByTestId('podium-player-3')).toBeNull();
    expect(screen.getByTestId('avatar-Jean')).toBeTruthy();
    expect(screen.getByText('Jean')).toBeTruthy();
    expect(screen.queryByText('9 gols · 4 assistências')).toBeNull();
  });

  it('mantém segundo e primeiro lugar quando há exatamente dois jogadores', async () => {
    const screen = await render(<RankingPodium players={players.slice(0, 2)} fotoById={new Map()} />);

    expect(within(screen.getByTestId('podium-player-1')).getByText('Jean')).toBeTruthy();
    expect(within(screen.getByTestId('podium-player-2')).getByText('Léo')).toBeTruthy();
    expect(screen.queryByTestId('podium-player-3')).toBeNull();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('mostra três jogadores nas posições corretas com seus dados', async () => {
    const screen = await render(<RankingPodium players={players} fotoById={new Map()} />);

    expect(within(screen.getByTestId('podium-player-1')).getByText('Jean')).toBeTruthy();
    expect(within(screen.getByTestId('podium-player-2')).getByText('Léo')).toBeTruthy();
    expect(within(screen.getByTestId('podium-player-3')).getByText('Higor')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Jean')).toBeTruthy();
    expect(screen.getByText('Léo')).toBeTruthy();
    expect(screen.getByText('Higor')).toBeTruthy();
    expect(screen.getByTestId('avatar-Léo')).toBeTruthy();
    expect(screen.getByTestId('avatar-Higor')).toBeTruthy();
    expect(screen.queryByText('7 gols · 2 assistências')).toBeNull();
    expect(screen.queryByText('5 gols · 1 assistência')).toBeNull();
  });

  it('deixa a base do primeiro lugar acima das demais', async () => {
    const screen = await render(<RankingPodium players={players} fotoById={new Map()} />);
    const firstHeight = StyleSheet.flatten(screen.getByTestId('podium-base-1').props.style).height as number;
    const secondHeight = StyleSheet.flatten(screen.getByTestId('podium-base-2').props.style).height as number;
    const thirdHeight = StyleSheet.flatten(screen.getByTestId('podium-base-3').props.style).height as number;

    expect(firstHeight).toBeGreaterThan(secondHeight);
    expect(firstHeight).toBeGreaterThan(thirdHeight);
  });

  it('abre a carta do jogador selecionado', async () => {
    const onPlayerPress = jest.fn();
    const screen = await render(<RankingPodium players={players} fotoById={new Map()} onPlayerPress={onPlayerPress} />);

    fireEvent.press(screen.getByLabelText('Ver carta de Jean'));

    expect(onPlayerPress).toHaveBeenCalledWith('jean');
  });
});
