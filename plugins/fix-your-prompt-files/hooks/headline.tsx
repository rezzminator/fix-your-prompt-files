import type { ClientModule } from 'claude-code';
import { ARRIVAL_MS, headlinePixels, pixelRuns, type Headline } from '../src/headline';

// The poster's headline on the surface's own clock: it arrives once, the crack shooting down through the words, and says
// so; the band then draws the still picture itself, so a late or lost frame cannot leave the poster half dark. A viewer
// who asked for less motion gets the still picture at once.

const FRAME_MS = 45;

type Arrival = { time: number };

const HeadlinePicture: ClientModule<Headline, Arrival> = (head, surface) => {
  const { Box, Text } = surface.elements;
  if (surface.state === undefined && !surface.isMotionReduced) {
    let ticks = 0;
    const start = Date.now();
    const stop = surface.every(FRAME_MS, () => {
      ticks += 1;
      // On a busy machine the frames come late: the arrival then skips ahead, so it never lasts longer than it should.
      const time = Math.min(1, Math.max(ticks * FRAME_MS, Date.now() - start) / ARRIVAL_MS);
      surface.setState({ time });
      if (time < 1) return;
      stop();
      surface.post('arrived');
    });
    surface.setState({ time: 0 });
  }
  const time = surface.isMotionReduced ? 1 : surface.state?.time ?? 0;
  return (
    <Box flexDirection="column" width={head.columns} height={head.rows}>
      {pixelRuns(headlinePixels(head, time)).map((line, y) => (
        <Text key={`r${y}`} wrap="truncate">{line.map((run, x) => <Text key={`c${x}`} color={run.color} backgroundColor={run.ground}>{run.text}</Text>)}</Text>
      ))}
    </Box>
  );
};
export default HeadlinePicture;
