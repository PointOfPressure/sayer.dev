/* Routing: a pipe puzzle that pays out.

   A board is a spanning tree grown from the source, then every tile is turned
   a random number of quarter turns. Turn them back until every tile is fed and
   nothing points at nothing. Because the board is a tree over all cells, a
   solution always exists and the only thing standing between the player and it
   is reading the shape.

   No timer. This is the part of the game you play on a bus. */
CK.Route = (function () {
  "use strict";
  var Game = CK.Game;

  /* connection bits, clockwise from north */
  var N = 1, E = 2, S = 4, W = 8;
  var DIR = [
    { bit: N, dx: 0, dy: -1, opp: S },
    { bit: E, dx: 1, dy: 0, opp: W },
    { bit: S, dx: 0, dy: 1, opp: N },
    { bit: W, dx: -1, dy: 0, opp: E }
  ];

  function rot(mask, times) {
    for (var i = 0; i < times; i++) {
      mask = ((mask << 1) | (mask >> 3)) & 15;
    }
    return mask;
  }

  /* Randomised depth-first growth. Every cell ends up in one tree, so every
     cell is reachable and every board is solvable. */
  function generate(size) {
    var cells = [], i, x, y;
    for (i = 0; i < size * size; i++) { cells.push(0); }
    var sx = Math.floor(Math.random() * size), sy = Math.floor(Math.random() * size);
    var start = sy * size + sx;
    var seen = {}, stack = [start];
    seen[start] = 1;
    while (stack.length) {
      /* take from a random point in the stack rather than the end: pure DFS
         makes one long snake, and a long snake is a boring board */
      var pick = Math.random() < 0.65 ? stack.length - 1
                                      : Math.floor(Math.random() * stack.length);
      var cur = stack[pick];
      var cx = cur % size, cy = Math.floor(cur / size);
      var options = [];
      for (i = 0; i < 4; i++) {
        var nx = cx + DIR[i].dx, ny = cy + DIR[i].dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) { continue; }
        var id = ny * size + nx;
        if (seen[id]) { continue; }
        options.push({ id: id, d: i });
      }
      if (!options.length) { stack.splice(pick, 1); continue; }
      var o = options[Math.floor(Math.random() * options.length)];
      cells[cur] |= DIR[o.d].bit;
      cells[o.id] |= DIR[o.d].opp;
      seen[o.id] = 1;
      stack.push(o.id);
    }

    var turns = [], solved = cells.slice();
    for (i = 0; i < cells.length; i++) {
      var t = Math.floor(Math.random() * 4);
      turns.push(t);
      cells[i] = rot(cells[i], t);
    }
    /* a board that starts solved is not a board */
    var already = true;
    for (i = 0; i < cells.length; i++) { if (cells[i] !== solved[i]) { already = false; break; } }
    if (already) { cells[start] = rot(cells[start], 1); }

    return { size: size, cells: cells, source: start, moves: 0 };
  }

  /* Everything the source can reach through matching connections. */
  function lit(board) {
    var size = board.size, seen = {}, stack = [board.source];
    seen[board.source] = 1;
    while (stack.length) {
      var cur = stack.pop(), cx = cur % size, cy = Math.floor(cur / size);
      for (var i = 0; i < 4; i++) {
        if (!(board.cells[cur] & DIR[i].bit)) { continue; }
        var nx = cx + DIR[i].dx, ny = cy + DIR[i].dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) { continue; }
        var id = ny * size + nx;
        if (seen[id] || !(board.cells[id] & DIR[i].opp)) { continue; }
        seen[id] = 1;
        stack.push(id);
      }
    }
    return seen;
  }

  /* Solved when every cell is fed and no pipe ends in mid air. */
  function solved(board) {
    var size = board.size, on = lit(board), i;
    for (i = 0; i < board.cells.length; i++) {
      if (!on[i]) { return false; }
      var cx = i % size, cy = Math.floor(i / size);
      for (var d = 0; d < 4; d++) {
        if (!(board.cells[i] & DIR[d].bit)) { continue; }
        var nx = cx + DIR[d].dx, ny = cy + DIR[d].dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) { return false; }
        if (!(board.cells[ny * size + nx] & DIR[d].opp)) { return false; }
      }
    }
    return true;
  }

  function board() {
    var m = Game.state.mini;
    if (!m.routeBoard || !m.routeBoard.cells || !m.routeBoard.size) {
      m.routeBoard = generate(Math.max(3, Math.min(8, m.routeSize || 4)));
    }
    return m.routeBoard;
  }

  function turn(index, back) {
    var b = board();
    if (index < 0 || index >= b.cells.length) { return null; }
    b.cells[index] = rot(b.cells[index], back ? 3 : 1);
    b.moves++;
    Game.saveSoon();
    if (!solved(b)) { Game.emit("route", "turn"); return { done: false }; }

    var m = Game.state.mini;
    m.routes++;
    m.routeRun++;
    if (b.size > (m.routeBest || 0)) { m.routeBest = b.size; }
    /* boards grow every third solve, so the reward per board keeps pace with
       the time it costs */
    m.routeSize = Math.min(8, 4 + Math.floor(m.routes / 3));
    m.routeBoard = generate(m.routeSize);
    Game.recompute(); Game.checkAch(); Game.save();
    Game.emit("route", "solved");
    return { done: true, size: b.size, moves: b.moves, run: m.routeRun };
  }

  function skip() {
    var m = Game.state.mini;
    m.routeBoard = generate(Math.max(3, Math.min(8, m.routeSize || 4)));
    Game.saveSoon();
    Game.emit("route", "skip");
  }

  /* what the boards solved this run are currently worth */
  function bonus() { return Math.pow(1.08, Game.state.mini.routeRun || 0); }

  return { board: board, turn: turn, skip: skip, lit: lit, solved: solved,
           bonus: bonus, generate: generate, DIR: DIR };
})();
