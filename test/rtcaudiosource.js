/* eslint no-undefined:0 */
"use strict";

const test = require("tape");

const { RTCAudioSink, RTCAudioSource } = require("..").nonstandard;

function createData(bitsPerSample) {
  const sampleRate = 8000;
  const channelCount = 1;
  const numberOfFrames = sampleRate / 100; // 10 ms

  const length = channelCount * numberOfFrames;
  const byteLength = (length * bitsPerSample) / 8;

  const samples =
    {
      8: new Int8Array(length),
      16: new Int16Array(length),
      32: new Int32Array(length),
    }[bitsPerSample] || new Uint8Array(byteLength);

  samples[0] = (-1 * Math.pow(2, bitsPerSample)) / 2;

  return {
    samples,
    sampleRate,
    bitsPerSample,
    channelCount,
    numberOfFrames,
  };
}

function createTest(bitsPerSample) {
  test(`RTCAudioSource (${bitsPerSample}-bit)`, (t) => {
    const source = new RTCAudioSource();
    const track = source.createTrack();
    t.ok(
      !track.stopped,
      "createTrack() returns a non-stopped MediaStreamTrack",
    );

    const sink = new RTCAudioSink(track);
    const data = createData(bitsPerSample);
    // The source delivers silence whenever it has nothing queued, so the frame
    // pushed below is not necessarily the first one the sink sees.
    const receivedDataPromise = new Promise((resolve) => {
      sink.ondata = (received) => {
        if (received.samples[0] !== 0) {
          resolve(received);
        }
      };
    });

    t.equal(source.onData(data), undefined, "onData() returns undefined");

    receivedDataPromise.then((receivedData) => {
      t.deepEqual(receivedData, Object.assign({ type: "data" }, data));

      track.stop();

      sink.stop();

      t.end();
    });
  });
}

/**
 * A pause in the audio reaches the sinks as silence, at the same 10 ms pace
 * and in the same format as the audio before it.
 *
 * Why it matters: WebRTC moves a track's RTP timestamp forward only when the
 * source hands it a frame. A source that hands over nothing while its queue is
 * empty erases every pause from the track's timeline, so a recording of the
 * track is shorter than the call and drifts out of sync with the other side.
 */
test("RTCAudioSource delivers silence while its queue is empty", (t) => {
  const source = new RTCAudioSource();
  const track = source.createTrack();
  const sink = new RTCAudioSink(track);

  const received = [];
  sink.ondata = (data) => received.push(data);

  // One 10 ms frame of sound, then nothing: a 300 ms pause is 30 ticks.
  const spoken = createData(16);
  source.onData(spoken);

  setTimeout(() => {
    sink.stop();
    track.stop();

    // Silence may come before the frame too (see the next test), so find it.
    const spokenAt = received.findIndex((frame) => frame.samples[0] !== 0);
    t.ok(spokenAt >= 0, "the queued frame arrives");
    const first = received[spokenAt];
    const pause = received.slice(spokenAt + 1);
    t.deepEqual(
      first && first.samples,
      spoken.samples,
      "the queued frame arrives unchanged",
    );
    // 20 of the 30 ticks leaves room for a slow machine; before the fix
    // the pause delivered none.
    t.ok(
      pause.length >= 20,
      `the pause is delivered as frames (got ${pause.length})`,
    );
    t.ok(
      pause.every(
        (frame) =>
          frame.sampleRate === spoken.sampleRate &&
          frame.channelCount === spoken.channelCount &&
          frame.bitsPerSample === spoken.bitsPerSample &&
          frame.numberOfFrames === spoken.numberOfFrames,
      ),
      "each frame of the pause keeps the format of the audio before it",
    );
    t.ok(
      pause.every((frame) => frame.samples.every((sample) => sample === 0)),
      "each frame of the pause is silent",
    );
    t.end();
  }, 300);
});

/**
 * A track is live from its first listener: the sinks get silence before any
 * sound has been pushed.
 *
 * Why it matters: a recorder starts a track's file at the first packet it
 * receives. A source that sends nothing until its first sound starts that file
 * late, so the whole track plays early against the other participants.
 */
test("RTCAudioSource delivers silence before any sound is pushed", (t) => {
  const source = new RTCAudioSource();
  const track = source.createTrack();
  const sink = new RTCAudioSink(track);

  const received = [];
  sink.ondata = (data) => received.push(data);

  // Nothing is pushed: 200 ms is 20 ticks, and 10 leaves room for a slow
  // machine. Before the fix the sink received nothing at all.
  setTimeout(() => {
    sink.stop();
    track.stop();

    t.ok(
      received.length >= 10,
      `frames arrive with nothing pushed (got ${received.length})`,
    );
    t.ok(
      received.every((frame) => frame.samples.every((sample) => sample === 0)),
      "every one of them is silent",
    );
    t.end();
  }, 200);
});

// createTest(8);
createTest(16);
// createTest(32);
// createTest(64);
