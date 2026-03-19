const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors:{ origin:'*' } });

app.use(express.static(path.join(__dirname, 'public')));

// ============================================================
//  CONSTANTS (shared with client via INIT_DATA)
// ============================================================
const TILE = 40, COLS = 20, ROWS = 16;
const PLAYER_SPD  = 120;
const SEEKER_SPD  = 105;
const VISION_RANGE = 195;
const VISION_FOV   = Math.PI / 2;
const INTERACT_R   = 58;
const INSPECT_R    = 64;
const INSPECT_DUR  = 2.0;
const HIDING_TIME  = 30;
const SEEKING_TIME = 60;
const TICK_MS      = 33; // ~30fps

const MAP = [
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,1,1,0,1,1,1,0,0,0,0,0,0,1,1,0,1,1,1,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
];

const RAW_FURNITURE = [
  { id:0,  name:'Sofa',         tx:2,  ty:2,  tw:2, th:1, col:'#4a3728', canHide:true  },
  { id:1,  name:'Bookshelf',    tx:1,  ty:4,  tw:1, th:2, col:'#2a1f15', canHide:true  },
  { id:2,  name:'Plant',        tx:5,  ty:1,  tw:1, th:1, col:'#1a4a1a', canHide:false },
  { id:3,  name:'Coffee Table', tx:3,  ty:4,  tw:1, th:1, col:'#3a2a1a', canHide:false },
  { id:4,  name:'Dining Table', tx:8,  ty:3,  tw:3, th:2, col:'#2a2010', canHide:false },
  { id:5,  name:'Cabinet',      tx:12, ty:1,  tw:1, th:2, col:'#1e1a14', canHide:true  },
  { id:6,  name:'Plant',        tx:7,  ty:1,  tw:1, th:1, col:'#1a4a1a', canHide:false },
  { id:7,  name:'Bed',          tx:15, ty:2,  tw:2, th:3, col:'#3a2a4a', canHide:true  },
  { id:8,  name:'Wardrobe',     tx:18, ty:1,  tw:1, th:3, col:'#1a1510', canHide:true  },
  { id:9,  name:'Desk',         tx:14, ty:5,  tw:2, th:1, col:'#2a2018', canHide:false },
  { id:10, name:'Fridge',       tx:1,  ty:8,  tw:1, th:2, col:'#202530', canHide:true  },
  { id:11, name:'Stove',        tx:1,  ty:11, tw:2, th:1, col:'#252020', canHide:false },
  { id:12, name:'KitchenTable', tx:3,  ty:12, tw:2, th:2, col:'#2a2010', canHide:true  },
  { id:13, name:'Barrel',       tx:5,  ty:13, tw:1, th:1, col:'#3a2a10', canHide:true  },
  { id:14, name:'Box Stack',    tx:7,  ty:9,  tw:1, th:2, col:'#3a3010', canHide:true  },
  { id:15, name:'Basket',       tx:11, ty:12, tw:1, th:1, col:'#302820', canHide:true  },
  { id:16, name:'Crate',        tx:12, ty:8,  tw:1, th:1, col:'#3a3010', canHide:true  },
  { id:17, name:'Shelves',      tx:18, ty:9,  tw:1, th:3, col:'#1e1a14', canHide:true  },
  { id:18, name:'Crates',       tx:15, ty:11, tw:2, th:1, col:'#3a3010', canHide:true  },
  { id:19, name:'Old Barrel',   tx:14, ty:13, tw:1, th:2, col:'#3a2a10', canHide:true  },
];

// ============================================================
//  ROOMS
// ============================================================
const rooms = new Map(); // roomId → RoomState
let waitingRoom = null;  // roomId of a room waiting for 2nd player

// ============================================================
//  HELPERS
// ============================================================
function walkable(tx, ty) {
  return ty >= 0 && ty < ROWS && tx >= 0 && tx < COLS && MAP[ty][tx] === 0;
}

function canStep(px, py, r) {
  for (const [ox, oy] of [[-r,-r],[r,-r],[-r,r],[r,r]]) {
    const tx = Math.floor((px+ox)/TILE), ty = Math.floor((py+oy)/TILE);
    if (ty < 0 || ty >= ROWS || tx < 0 || tx >= COLS) return false;
    if (MAP[ty][tx] === 1) return false;
  }
  return true;
}

function los(x1, y1, x2, y2) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2-x1, y2-y1) / 18));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor((x1+(x2-x1)*t)/TILE), ty = Math.floor((y1+(y2-y1)*t)/TILE);
    if (ty >= 0 && ty < ROWS && tx >= 0 && tx < COLS && MAP[ty][tx] === 1) return false;
  }
  return true;
}

function inCone(sx, sy, sfacing, px, py) {
  const dx = px-sx, dy = py-sy;
  const dist = Math.hypot(dx, dy);
  if (dist > VISION_RANGE) return false;
  let diff = Math.atan2(dy, dx) - sfacing;
  while (diff > Math.PI)  diff -= 2*Math.PI;
  while (diff < -Math.PI) diff += 2*Math.PI;
  if (Math.abs(diff) > VISION_FOV/2) return false;
  return los(sx, sy, px, py);
}

// ============================================================
//  ROOM FACTORY
// ============================================================
function createRoom(id) {
  return {
    id,
    players: {},        // socketId → { role, keys, x, y, facing, hidden, hidingInId, name }
    furniture: RAW_FURNITURE.map(f => ({ ...f, inspectedBy: null })),
    phase: 'waiting',   // waiting | hiding | seeking | won | lost
    timer: HIDING_TIME,
    loopInterval: null,
    lastTick: Date.now(),
    inspecting: null,   // { furnId, timer }
  };
}

function resetRoom(room) {
  room.furniture = RAW_FURNITURE.map(f => ({ ...f, inspectedBy: null }));
  room.phase  = 'hiding';
  room.timer  = HIDING_TIME;
  room.lastTick = Date.now();
  room.inspecting = null;

  for (const pid in room.players) {
    const p = room.players[pid];
    if (p.role === 'hider') { p.x = 9.5*TILE; p.y = 3.5*TILE; }
    else                    { p.x = 9.5*TILE; p.y = 11.5*TILE; }
    p.hidden = false;
    p.hidingInId = null;
    p.facing = -Math.PI/2;
  }
}

// ============================================================
//  GAME TICK
// ============================================================
function tick(room) {
  const now = Date.now();
  const dt = Math.min((now - room.lastTick) / 1000, 0.1);
  room.lastTick = now;

  if (room.phase !== 'hiding' && room.phase !== 'seeking') return;

  const hider  = Object.values(room.players).find(p => p.role === 'hider');
  const seeker = Object.values(room.players).find(p => p.role === 'seeker');
  if (!hider || !seeker) return;

  // Move players
  movePlayer(hider,  hider.role  === 'hider'  ? PLAYER_SPD : PLAYER_SPD, dt);
  movePlayer(seeker, seeker.role === 'seeker' ? SEEKER_SPD : SEEKER_SPD, dt);

  // Hider hide/unhide (E key edge-detected server-side: client sends hidePressed flag)
  if (hider.hidePressed) {
    hider.hidePressed = false;
    if (hider.hidden) {
      hider.hidden = false; hider.hidingInId = null;
    } else {
      const nearFurn = findNearFurn(hider);
      if (nearFurn) { hider.hidden = true; hider.hidingInId = nearFurn.id; }
    }
  }
  if (hider.hidden && hider.hidingInId != null) {
    const f = room.furniture.find(f => f.id === hider.hidingInId);
    if (f) { hider.x = (f.tx+f.tw/2)*TILE; hider.y = (f.ty+f.th/2)*TILE; }
  }

  // Phase timer
  room.timer -= dt;

  if (room.phase === 'hiding' && room.timer <= 0) {
    room.phase = 'seeking';
    room.timer = SEEKING_TIME;
    io.to(room.id).emit('phaseChange', { phase:'seeking' });
  }

  if (room.phase === 'seeking') {
    // Vision cone catch (only undisguised hider)
    if (!hider.hidden && inCone(seeker.x, seeker.y, seeker.facing, hider.x, hider.y)) {
      endGame(room, 'seeker', 'Seeker spotted the hider!');
      return;
    }
    // Proximity catch (both exposed AND very close)
    const dist = Math.hypot(seeker.x - hider.x, seeker.y - hider.y);
    if (!hider.hidden && dist < 28) {
      endGame(room, 'seeker', 'Seeker tagged the hider!');
      return;
    }
    // Seeker inspects — pressing E near furniture to trigger inspection
    if (seeker.inspectPressed) {
      seeker.inspectPressed = false;
      const nearFurn = findNearFurn(seeker);
      if (nearFurn && !room.inspecting) {
        room.inspecting = { furnId: nearFurn.id, timer: INSPECT_DUR };
        nearFurn.inspectedBy = seeker.id;
        io.to(room.id).emit('inspectStart', { furnId: nearFurn.id });
      }
    }
    // Tick inspection
    if (room.inspecting) {
      room.inspecting.timer -= dt;
      if (room.inspecting.timer <= 0) {
        const furnId = room.inspecting.furnId;
        // Did hider inspect same furniture?
        if (hider.hidden && hider.hidingInId === furnId) {
          endGame(room, 'seeker', 'Seeker found the hiding spot!');
          return;
        }
        room.inspecting = null;
        io.to(room.id).emit('inspectEnd', { furnId });
      }
    }
    // Time up
    if (room.timer <= 0) {
      endGame(room, 'hider', 'Hider survived the full round!');
      return;
    }
  }

  // Broadcast state
  broadcastState(room);
}

function movePlayer(p, spd, dt) {
  const keys = p.keys || {};
  let vx = 0, vy = 0;
  if (keys.left)  vx -= 1;
  if (keys.right) vx += 1;
  if (keys.up)    vy -= 1;
  if (keys.down)  vy += 1;
  if (vx && vy) { vx *= 0.707; vy *= 0.707; }
  const nx = p.x + vx*spd*dt;
  const ny = p.y + vy*spd*dt;
  const r = 9;
  if (canStep(nx, p.y, r)) p.x = nx;
  if (canStep(p.x, ny, r)) p.y = ny;
  if (vx || vy) p.facing = Math.atan2(vy, vx);
}

function findNearFurn(p) {
  let best = INTERACT_R, found = null;
  for (const f of RAW_FURNITURE) {
    if (!f.canHide) continue;
    const d = Math.hypot(p.x - (f.tx+f.tw/2)*TILE, p.y - (f.ty+f.th/2)*TILE);
    if (d < best) { best = d; found = f; }
  }
  return found;
}

function broadcastState(room) {
  const hider  = Object.values(room.players).find(p => p.role === 'hider');
  const seeker = Object.values(room.players).find(p => p.role === 'seeker');

  const base = {
    phase:    room.phase,
    timer:    room.timer,
    furniture: room.furniture.map(f => ({ id:f.id, inspectedBy:f.inspectedBy })),
    inspecting: room.inspecting,
    seeker: seeker ? {
      x: seeker.x, y: seeker.y,
      facing: seeker.facing,
      name: seeker.name
    } : null,
  };

  // Hider gets full info
  if (hider) {
    io.to(hider.socketId).emit('state', {
      ...base,
      role: 'hider',
      self: { x:hider.x, y:hider.y, hidden:hider.hidden, hidingInId:hider.hidingInId },
      hider: { x:hider.x, y:hider.y, hidden:hider.hidden, hidingInId:hider.hidingInId, name:hider.name },
    });
  }

  // Seeker: during hiding phase, hider position is hidden
  if (seeker) {
    const hiderData = (room.phase === 'hiding')
      ? null  // seeker cannot see hider during hiding phase
      : hider ? {
          x: hider.x, y: hider.y,
          hidden: hider.hidden,
          hidingInId: hider.hidingInId,
          name: hider.name,
        } : null;

    io.to(seeker.socketId).emit('state', {
      ...base,
      role: 'seeker',
      self: { x:seeker.x, y:seeker.y, facing:seeker.facing },
      hider: hiderData,
    });
  }
}

function endGame(room, winner, msg) {
  room.phase = winner === 'hider' ? 'won' : 'lost';
  clearInterval(room.loopInterval);
  io.to(room.id).emit('gameOver', { winner, msg });
}

// ============================================================
//  SOCKET.IO
// ============================================================
io.on('connection', socket => {
  console.log('+ connect', socket.id);
  let myRoomId = null;

  // ---- JOIN ----
  socket.on('join', ({ name }) => {
    let room;
    if (waitingRoom && rooms.has(waitingRoom)) {
      room = rooms.get(waitingRoom);
      waitingRoom = null;
    } else {
      const rid = Math.random().toString(36).slice(2, 8);
      room = createRoom(rid);
      rooms.set(rid, room);
      waitingRoom = rid;
    }

    myRoomId = room.id;
    socket.join(room.id);

    // Assign role: first player = hider, second = seeker
    const existingRoles = Object.values(room.players).map(p => p.role);
    const role = existingRoles.includes('hider') ? 'seeker' : 'hider';
    const startX = role === 'hider' ? 9.5*TILE : 9.5*TILE;
    const startY = role === 'hider' ? 3.5*TILE  : 11.5*TILE;

    room.players[socket.id] = {
      socketId: socket.id,
      role, name: name || (role === 'hider' ? 'Hider' : 'Seeker'),
      x: startX, y: startY,
      facing: -Math.PI/2,
      hidden: false, hidingInId: null,
      keys: {}, hidePressed: false, inspectPressed: false,
    };

    socket.emit('joined', {
      role,
      roomId: room.id,
      map: MAP,
      furniture: RAW_FURNITURE,
      playersInRoom: Object.keys(room.players).length,
    });

    // Both players joined?
    if (Object.keys(room.players).length === 2) {
      io.to(room.id).emit('start', { phase:'hiding', timer:HIDING_TIME });
      room.phase = 'hiding';
      room.loopInterval = setInterval(() => tick(room), TICK_MS);
    } else {
      socket.emit('waiting', { msg:'Waiting for another player...' });
    }
  });

  // ---- INPUT ----
  socket.on('input', data => {
    if (!myRoomId) return;
    const room = rooms.get(myRoomId);
    if (!room) return;
    const p = room.players[socket.id];
    if (!p) return;
    p.keys = data.keys || {};
    if (data.hidePressed)    p.hidePressed    = true;
    if (data.inspectPressed) p.inspectPressed = true;
  });

  // ---- RESTART ----
  socket.on('restart', () => {
    if (!myRoomId) return;
    const room = rooms.get(myRoomId);
    if (!room || room.phase !== 'won' && room.phase !== 'lost') return;
    room.restartVotes = (room.restartVotes || 0) + 1;
    if (room.restartVotes >= 2) {
      room.restartVotes = 0;
      resetRoom(room);
      io.to(room.id).emit('start', { phase:'hiding', timer:HIDING_TIME });
      room.loopInterval = setInterval(() => tick(room), TICK_MS);
    } else {
      io.to(room.id).emit('restartVote', { votes: room.restartVotes });
    }
  });

  // ---- DISCONNECT ----
  socket.on('disconnect', () => {
    console.log('- disconnect', socket.id);
    if (!myRoomId) return;
    const room = rooms.get(myRoomId);
    if (!room) return;
    clearInterval(room.loopInterval);
    delete room.players[socket.id];
    io.to(myRoomId).emit('playerLeft', { msg:'The other player disconnected.' });
    if (waitingRoom === myRoomId) waitingRoom = null;
    if (Object.keys(room.players).length === 0) rooms.delete(myRoomId);
  });
});

// ============================================================
//  START
// ============================================================
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Hide & Seek server running on :${PORT}`));
