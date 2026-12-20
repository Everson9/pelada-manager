# Pelada Manager

App para organizar a pelada da semana: check-in de quem chegou, sorteio de times equilibrados, fila de quem joga, caixa do grupo, ranking e carta de cada jogador.

Projeto pessoal, construído e mantido por mim ao longo de meses, com versão web (PWA) e Android. **O serviço foi encerrado**; o código fica aqui como portfólio.

| Check-in | Times | Partida | Carta do jogador |
|---|---|---|---|
| ![Check-in](loja/screenshots/matchday.png) | ![Times](loja/screenshots/matchday-times.png) | ![Partida](loja/screenshots/matchday-partida.png) | ![Carta](loja/screenshots/minha-carta.png) |

## O que faz
- Check-in por ordem de chegada, que define a prioridade no sorteio
- Sorteio de times considerando o nível de cada jogador e os goleiros
- Caixa da pelada: cobranças, extrato e saldo
- Mural de avisos, ranking, histórico e carta com XP
- Assinatura no plano Pro

## Stack
TypeScript · React Native (Expo) · Supabase (PostgreSQL com Row Level Security, Auth, Storage e Edge Functions) · testes com Jest

## Rodar
```bash
npm install
cp .env.example .env   # preencha com o seu projeto Supabase (as migrations estão em supabase/)
npx expo start
```
