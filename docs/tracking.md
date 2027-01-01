# How well tracking works

Measured on the eight demo clips, which are rendered from 3D scenes, so the right answer is known exactly. Run it yourself with `npm run measure`.

"Poor" is the same clip shrunk to 720p, blurred, given noise, washed out and heavily compressed (`npm run measure -- --hard`).

**These clips are easier than real matches.** There are no close-ups, rain, long shadows, moving adverts or replays, and the players are simple figures. A good result here doesn't prove that tracking works on real footage. That hasn't been tested yet.

## Camera

How far a drawing sits from where it belongs, on average over the whole clip, after lining up one frame by hand. Pixels are of a 1920-wide picture.

|              | Clean  | Poor   |
| ------------ | ------ | ------ |
| Football     | 0.5 px | 2.1 px |
| Rugby union  | 0.1 px | 0.8 px |
| Rugby league | 0.1 px | 0.4 px |
| Hockey       | 0.2 px | 1.5 px |
| Basketball   | 0.2 px | 0.8 px |
| Tennis       | 0.1 px | 0.8 px |
| Cricket      | 0.9 px | 3.2 px |
| Dressage     | 2.0 px | 2.4 px |

Both start from a line-up that is a few pixels out at every point, as a person's would be. They count everywhere the sport is played, not just inside the lines.

In cricket that is the whole outfield, measured from a strip 3 metres wide. 95% of it is within 1.9 px (0.3 m) on the clean clip and 7.3 px (0.9 m) on the poor one. A dressage arena has nothing painted to snap to, so it keeps whatever error the line-up had.

## Players

- **Found**: share of players spotted when it looks, which is every third frame.
- **Followed**: share of the time that a path is on the player.
- **Same path**: how much of that time is spent on one unbroken path. The rest needs a correction by hand.

|              | Found | False | Followed | Same path |
| ------------ | ----- | ----- | -------- | --------- |
| Tennis       | 100%  | 0%    | 100%     | 100%      |
| Dressage     | 99%   | 0%    | 100%     | 100%      |
| Cricket      | 99%   | 0%    | 100%     | 96%       |
| Football     | 96%   | 1%    | 99%      | 99%       |
| Hockey       | 88%   | 4%    | 95%      | 94%       |
| Basketball   | 91%   | 1%    | 98%      | 84%       |
| Rugby league | 89%   | 5%    | 94%      | 81%       |
| Rugby union  | 87%   | 6%    | 92%      | 66%       |

Rugby is hardest because players bunch up and hide each other. On the poor clips, 65% to 98% were found.

The dressage clip has one horse. Its path is 0.3 m from the truth on average, and up to 0.8 m when the horse faces the camera or faces away. So a trail shows the shape of a circle well, but isn't a way to measure one to the nearest half metre.

## Choices

- **Each sport says how far outside the lines people still play.** Tennis players stand metres behind the baseline, but on a football pitch anyone that far out is a ball kid or a coach.
- **Wood and clay get tighter colour limits than grass.** Drawings go behind anything near a player that isn't the colour of the floor. Skin is close to both, so those limits come from how much the floor really varies in the picture.
- **Cricket and dressage assume a level camera.** Four points placed by hand can be explained by many cameras, and a strip 3 metres wide leaves far too much room: two pixels out on the creases put the outfield 87 pixels out. Allowing only what a level camera with square pixels could see brought that down to 6, and snapping to the creases to 1.
- **In cricket, each frame trusts the camera's movement over the creases.** They are short, and on poor video following them closely put the outfield 12 pixels out.
- **A horse and its rider are followed as one.** Seen head-on, the model takes them for one very tall person, so anyone over 2.1 m tall in an arena counts as a horse. People on foot don't.
- **YOLOX-nano finds the players.** It is 3.6 MB, under the Apache licence, and was trained on real photographs. D-FINE-nano found fewer than half to three quarters of them on the same frames, and YOLOX-tiny was slightly better but over five times the size and about four times slower.
- **Finding players by colour is the backup** for when the model can't load. It found 74–85%.
- **The camera is assumed to turn and zoom from one spot**, like a TV camera on a gantry. If that doesn't fit, a freer model takes over.
- **Each frame is compared with one a few frames back.** Comparing neighbours let heavy compression freeze the grass, which put drawings 200 pixels out by the end of a clip.
