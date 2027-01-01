# Pundit

Draw on sports video in the browser. Drawings lie on the pitch, players run over them, and spotlights follow whoever you pick.

**Try it: [pundit.jamielynch.co.uk](https://pundit.jamielynch.co.uk)**

![A football clip with a spotlight, an area, an arrow and a ring drawn on the pitch](guide/present.jpg)

It works for football, rugby union, rugby league, hockey, basketball, tennis, cricket and dressage. There is no server: videos are opened from your computer and stay there.

## Using it

The app offers a short tour on your first visit, and [the guide](https://pundit.jamielynch.co.uk/guide/) covers everything.

- **Prepare**: open a video, line up the pitch, track the clip and draw. Tracking can take a few minutes, so do it before you go on air.
- **Present**: play, jog and draw live, and bring on prepared drawings one at a time. **Output window** opens a second window with only the picture and drawings, for viewers. Double-click it for full screen.
- **Make a clip**: freeze frames, set when each drawing comes on, and save an MP4.

Clips marked in [Touchline](https://touchline.jamielynch.co.uk) can be imported from **Project**. Its JSON export is the safer choice, because its CSV doesn't say how many frames its timecodes count to a second.

### Limits

- Use Chrome or Edge in the studio. Other browsers aren't tested.
- It opens MP4, MOV and WebM. ProRes and MXF need converting first, and so does HEVC in some browsers.
- Saved videos have no sound.
- The output is a window, so send it out over HDMI or capture the window. An OBS browser source won't work.
- Offside lines are a guide, not a ruling.
- Tracking has only been tested on animated clips so far. See [docs/tracking.md](docs/tracking.md).

## Development

Needs Node 22.18 or later.

```sh
npm install
npm run dev      # start the app
npm run lint
npm test         # logic and tracking tests
npm run e2e      # browser tests (first run: npx playwright install chromium)
npm run build    # type check and build into dist/
npm run measure  # score the tracking against the demo clips
npm run pictures # retake the guide's pictures (first: npm run build, npm run preview)
npm run clips    # render the demo clips again (needs ffmpeg)
```

## How it fits together

- `src/model.ts`: what a project holds. Drawings are data, in metres on the pitch
- `src/pitch/`: pitch markings for each sport, and the geometry between pitch and picture
- `src/track/`: follows the camera and players. `tracker.worker.ts` runs it off the main thread
- `src/follow.ts`: who a drawing is on at each frame, including corrections made by hand
- `src/timeline.ts`: timing of the finished clip, with its freezes
- `src/draw/`: draws the shapes, then puts them between the grass and the players
- `src/video/`: exact frames in, finished MP4 out
- `src/app.ts`: everything the screens can do. `src/tools.ts` is what each drawing tool does with a finger or mouse
- `src/ui/`: the screens. `src/tour.ts` has the steps of the tour
- `guide/`: the guide, a plain HTML page
- `scenes/`: the animated demo clips, which also give exact answers to test the tracking against

## Credits

Players are found with [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) (Apache 2.0), run by ONNX Runtime Web. Video is read and written with Mediabunny. The original idea is from PyTouchAnalysis.
