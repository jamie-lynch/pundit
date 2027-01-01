# Pundit

- `npm run lint`, `npm test` and `npm run build` must pass before committing. Run `npm run e2e` after changing anything in `src/`.
- Everything runs in the browser. Never add anything that sends a video, or anything about it, to a server.
- The output window goes to viewers. It must never show tools, hints, loading or error messages.
- Live drawing, the output window and saved videos all draw through `src/draw/compositor.ts`. Don't draw anywhere else, or they will stop matching.
- Drawings are stored in pitch metres, or picture widths when drawn flat. Never store pixels.
- Pitch x runs along the length and y across it. From beside the pitch, y = 0 is the nearest touchline. From behind an end, x = 0 is the nearest end and y = 0 is on the right. Landmarks are named as seen from the side, and `nameFrom` turns the names round.
- Anything that differs between sports is a field of `Sport` in `src/pitch/sports.ts`: run-off, offside, usual camera, which sides it can be filmed from, line widths, whether horses or people are followed, floor colours. A new sport also needs a play in `scenes/plays.ts`, its rendered clip, and drawings in `src/demo.ts`.
- Cricket and dressage are `level`: line them up with `lineUp` from `src/pitch/level.ts`, never with `homography` alone. Anything far from the lines goes badly wrong otherwise.
- Write "player" in hints and pass them through `inWords`, which says "horse" in dressage.
- Tracking works at 960 pixels wide. Convert with `toPicture` and `fromPicture`, which include the half-pixel shift.
- A frame that isn't ready is waited for, never skipped, and drawings never show over the wrong frame.
- `src/timeline.ts`, `src/follow.ts` and `src/pitch/` are pure. Test them directly.
- After changing `src/track/`, run `npm run measure` and update `docs/tracking.md`.
- TypeScript also runs directly in Node for the scripts, so no enums or parameter properties, and imports include `.ts`.
- Demo drawings in `src/demo.ts` are placed by hand. Check them by eye if the clips change.
- When a button, tool, shortcut or limit changes, update `guide/index.html` and `src/tour.ts` to match. If the screens look different, run `npm run pictures`.
- The tour runs on its own copy of the demo and must never save. `App.keep` does nothing while it runs.
