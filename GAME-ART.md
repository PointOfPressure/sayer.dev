# Game art direction — supersedes the aesthetic section of AGENT-BRIEF.md

The earlier brief said "black background, white/grey shapes, no colour". That rule is
for **site chrome** — nav, cards, panels, forms. It was wrongly applied to game content
and the result is 40 games that look like grey rectangles moving over grey rectangles.
Donkey Kong is two grey circles and a ladder. That is the thing to fix.

## The distinction

- **Chrome stays monochrome.** Page header, HUD chips, buttons, overlays, panels: black,
  white, grey, glass. Do not touch this. It is what makes the site feel like one site.
- **The playfield is content and gets real art.** Colour, silhouette, animation and
  personality inside the canvas. A game people want to look at.

## What "real art" means here

1. **Readable silhouettes, not primitives.** A player is a character with a head, body
   and limbs — drawn with paths, not one circle. A barrel reads as a barrel. Enemies are
   distinguishable from each other at a glance.
2. **A palette per game, 3–5 colours, chosen deliberately.** Not neon, not rainbow.
   Think a considered poster palette: a warm dominant, a cool secondary, one hot accent
   for danger. Muted and rich beats saturated and cheap.
3. **The background is not just black.** A gradient, a horizon, a subtle parallax layer,
   a floor grid — something that gives depth. Still dark, still calm.
4. **Motion carries character.** Squash on landing, a tilt while turning, a flash on hit,
   particles on death, screen shake on impact. Small, sharp, not floaty.
5. **Juice on every state change.** Score popups, a flash when you clear a line, a
   satisfying sound-free "thunk" conveyed visually. Nothing should just vanish.

## Still banned
- The old site's phosphor green (`#72ff9f`, `#bbffd2`) as a *theme*. A green tree or a
  green enemy is fine; a green terminal aesthetic is not.
- Courier New / monospace as UI type.
- CRT scanlines, grain, glow overlays.
- Rainbow gradients on everything, and neon-on-black cyberpunk clichés.

## Difficulty
Any game with a computer opponent MUST expose a difficulty control in the chrome
(`.g-controls`, using `.btn` / `.btn-primary` as a segmented row) with at least three
levels, and the level must genuinely change the opponent — search depth, reaction time,
error rate, spawn rate. Persist the choice in localStorage.

## Copy
Describe the game plainly. No mystery-box writing, no "the void", no invented lore.
If a game is a reimplementation of a classic, say so.
