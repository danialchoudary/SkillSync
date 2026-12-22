import test from 'node:test';
import assert from 'node:assert/strict';
import { registerMessageHandlers } from '../../../socket/handlers/messageHandler.js';

test('message handlers do not allow clients to join or leave arbitrary rooms', () => {
  const listeners = new Map();
  const joinedRooms = [];
  const leftRooms = [];
  const socket = {
    user: { _id: 'authenticated-user-id' },
    on(event, handler) {
      listeners.set(event, handler);
    },
    join(roomId) {
      joinedRooms.push(roomId);
    },
    leave(roomId) {
      leftRooms.push(roomId);
    },
  };
  const io = { to() {} };

  registerMessageHandlers(socket, io);

  assert.equal(listeners.has('join_room'), false);
  assert.equal(listeners.has('leave_room'), false);

  assert.deepEqual(joinedRooms, []);
  assert.deepEqual(leftRooms, []);
});
