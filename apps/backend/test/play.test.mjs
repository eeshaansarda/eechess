import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { GameManager } from '../dist/GameManager.js';
import { User } from '../dist/User.js';

async function server() {
  const http = createServer();
  const wss = new WebSocketServer({ server: http });
  const manager = new GameManager();
  wss.on('connection', (socket, request) => {
    const playerId = new URL(request.url, 'http://localhost').searchParams.get('playerId');
    const user = new User(socket, playerId);
    manager.addUser(user);
    user.on('close', () => manager.removeUser(user));
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const clients = [];
  async function connect(id) {
    const socket = new WebSocket(`ws://127.0.0.1:${http.address().port}/?playerId=${id}`);
    clients.push(socket);
    const messages = [];
    const waiters = [];
    socket.on('message', (data) => {
      const message = JSON.parse(data.toString());
      const waiter = waiters.findIndex((entry) => entry.type === message.type);
      if (waiter >= 0) waiters.splice(waiter, 1)[0].resolve(message);
      else messages.push(message);
    });
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    return {
      send: (message) => socket.send(JSON.stringify(message)),
      next: (type) => {
        const index = messages.findIndex((message) => message.type === type);
        if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`No ${type} message`)), 2000);
          waiters.push({ type, resolve: (value) => { clearTimeout(timer); resolve(value); } });
        });
      },
    };
  }
  return { connect, close: async () => {
    for (const socket of clients) socket.terminate();
    await new Promise((resolve) => wss.close(resolve));
    await new Promise((resolve) => http.close(resolve));
  } };
}

// EECH-6 requires queue exit acknowledgement and a distinct spectator not-found state.
test('leaving the queue removes the waiting player and unknown games return an error', async () => {
  const app = await server();
  try {
    const first = await app.connect('first');
    first.send({ type: 'joinGame' });
    first.send({ type: 'leaveQueue' });
    await first.next('queueLeft');
    const second = await app.connect('second');
    second.send({ type: 'joinGame' });
    const third = await app.connect('third');
    third.send({ type: 'joinGame' });
    const [secondGame, thirdGame] = await Promise.all([second.next('initGame'), third.next('initGame')]);
    assert.equal(secondGame.payload.gameId, thirdGame.payload.gameId);
    const spectator = await app.connect('spectator');
    spectator.send({ type: 'joinGame', payload: { gameId: 'not-a-game' } });
    assert.equal((await spectator.next('error')).payload.message, 'Game not found. Check the ID and try again.');
    second.send({ type: 'resign' });
    await second.next('gameOver');
  } finally { await app.close(); }
});

// EECH-6 requires spectators and opponents to retain the actual final board.
test('the final checkmating move reaches the opponent and spectator', async () => {
  const app = await server();
  try {
    const white = await app.connect('white');
    const black = await app.connect('black');
    white.send({ type: 'joinGame' });
    black.send({ type: 'joinGame' });
    const [whiteGame] = await Promise.all([white.next('initGame'), black.next('initGame')]);
    const spectator = await app.connect('spectator');
    spectator.send({ type: 'joinGame', payload: { gameId: whiteGame.payload.gameId } });
    await spectator.next('gameState');
    for (const [player, opponent, from, to] of [[white, black, 'f2', 'f3'], [black, white, 'e7', 'e5'], [white, black, 'g2', 'g4']]) {
      player.send({ type: 'makeMove', payload: { move: { from, to } } });
      await Promise.all([opponent.next('move'), spectator.next('move')]);
    }
    black.send({ type: 'makeMove', payload: { move: { from: 'd8', to: 'h4' } } });
    const [opponentMove, spectatorMove, result] = await Promise.all([white.next('move'), spectator.next('move'), white.next('gameOver')]);
    assert.deepEqual(opponentMove.payload, { from: 'd8', to: 'h4' });
    assert.deepEqual(spectatorMove.payload, { from: 'd8', to: 'h4' });
    assert.equal(result.payload.winner, 'black');
  } finally { await app.close(); }
});

test('an unavailable game answers a reconnect request', async () => {
  const app = await server();
  try {
    const player = await app.connect('returning-player');
    player.send({ type: 'reconnect' });
    assert.deepEqual(await player.next('reconnectFailed'), { type: 'reconnectFailed' });
  } finally { await app.close(); }
});
